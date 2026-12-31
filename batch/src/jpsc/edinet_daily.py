"""EDINET の指標を、営業日ごとに metrics_edinet_daily へ保存する（python -m jpsc.edinet_daily）。

計算は edinet_metrics.calc_edinet_metrics を呼ぶだけ。M6 の試運転のあいだは metrics_daily に
書かないため、metrics_daily は対象銘柄の一覧と最新日を読むだけにする。
読み込みは銘柄ごとではなく、200 銘柄ずつ in でまとめて行い、upsert は 500 行ずつまとめる。
"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
import time
from typing import Any

from jpsc.config import Config
from jpsc.edinet_metrics import calc_edinet_metrics, pick_balance
from jpsc.metrics.compute import PAGE_SIZE
from jpsc.metrics.disclosure import resolve_latest
from jpsc.metrics.splits import adjust_disclosures, load_splits

TABLE = "metrics_edinet_daily"
CODE_CHUNK = 200  # in で一度に読む銘柄数
UPSERT_CHUNK = 500  # 一度に upsert する行数


def _paged(build: Any, page_size: int = PAGE_SIZE) -> list[dict[str, Any]]:
    """build() が返すクエリを、page_size 行ずつ range で分けて全部読む。"""
    rows: list[dict[str, Any]] = []
    while True:
        start = len(rows)
        data = build().range(start, start + page_size - 1).execute().data or []
        rows.extend(data)
        if len(data) < page_size:
            return rows


def latest_metric_date(supabase: Any) -> str | None:
    """metrics_daily の metric_date の最大値。無ければ None。"""
    res = (
        supabase.table("metrics_daily")
        .select("metric_date")
        .order("metric_date", desc=True)
        .limit(1)
        .execute()
    )
    rows = res.data or []
    return rows[0]["metric_date"] if rows else None


def target_codes(supabase: Any, metric_date: str) -> list[str]:
    """その日の metrics_daily に行がある銘柄コード（小型株ユニバース）。"""
    rows = _paged(
        lambda: (
            supabase.table("metrics_daily")
            .select("code")
            .eq("metric_date", metric_date)
            .order("code")
        )
    )
    return sorted({r["code"] for r in rows})


def _chunks(items: list[Any], size: int) -> list[list[Any]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def _group(rows: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    out: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        out.setdefault(r["code"], []).append(r)
    return out


def pick_holders(
    rows: list[dict[str, Any]], submitted: dict[str, Any], metric_date: str
) -> tuple[list[dict[str, Any]], str | None]:
    """その日までに提出された書類のうち as_of が最新の書類の行と、その doc_id。

    shareholders には提出日が無いため、edinet_documents.submitted_at（submitted）で判定する。
    """
    visible = {d for d, s in submitted.items() if s and str(s)[:10] <= metric_date}
    usable = [r for r in rows if r["doc_id"] in visible]
    if not usable:
        return [], None
    best = max(usable, key=lambda r: (str(r["as_of"]), r["doc_id"]))
    chosen = [r for r in usable if r["doc_id"] == best["doc_id"]]
    return chosen, best["doc_id"]


def build_rows(
    supabase: Any, codes: list[str], metric_date: str, failed: list[str]
) -> list[dict[str, Any]]:
    """codes（最大 CODE_CHUNK 銘柄）の指標の行をまとめ読みで作る。計算に失敗した銘柄は failed へ。"""
    prices = {
        r["code"]: r.get("close")
        for r in _paged(
            lambda: (
                supabase.table("daily_prices")
                .select("code,close")
                .in_("code", codes)
                .eq("trade_date", metric_date)
                .order("code")
            )
        )
    }
    fins = _group(
        _paged(
            lambda: (
                supabase.table("financial_statements")
                .select("*")
                .in_("code", codes)
                .lte("disclosed_date", metric_date)
                .order("code")
                .order("disclosed_date", desc=True)
            )
        )
    )
    balances = _group(
        _paged(
            lambda: (
                supabase.table("balance_details")
                .select("*")
                .in_("code", codes)
                .order("code")
                .order("period_end", desc=True)
                .order("doc_id")
            )
        )
    )
    holder_rows = _group(
        _paged(
            lambda: (
                supabase.table("shareholders")
                .select("*")
                .in_("code", codes)
                .order("code")
                .order("as_of", desc=True)
                .order("id")
            )
        )
    )
    doc_ids = sorted({r["doc_id"] for rs in holder_rows.values() for r in rs})
    submitted: dict[str, Any] = {}
    for part in _chunks(doc_ids, CODE_CHUNK):
        docs = (
            supabase.table("edinet_documents")
            .select("doc_id,submitted_at")
            .in_("doc_id", part)
            .execute()
            .data
            or []
        )
        submitted.update({d["doc_id"]: d.get("submitted_at") for d in docs})

    splits = load_splits(supabase)
    out: list[dict[str, Any]] = []
    for code in codes:
        try:
            frows = adjust_disclosures(fins.get(code, []), splits.get(code, []), metric_date)
            latest, fy = resolve_latest(frows, metric_date)
            balance = pick_balance(balances.get(code, []), metric_date)
            hrows = holder_rows.get(code, [])
            holders, holders_doc_id = pick_holders(
                hrows, {r["doc_id"]: submitted.get(r["doc_id"]) for r in hrows}, metric_date
            )
            metrics = calc_edinet_metrics(prices.get(code), latest, fy, balance, holders)
            out.append(
                {
                    "code": code,
                    "metric_date": metric_date,
                    **metrics,
                    "net_cash_as_of": latest.get("net_cash_as_of") if latest else None,
                    "balance_doc_id": balance["doc_id"] if balance else None,
                    "holders_doc_id": holders_doc_id,
                }
            )
        except Exception as e:  # noqa: BLE001 - 中身は出さず、型名と銘柄だけ残す
            print(f"{code}: 計算に失敗しました（{type(e).__name__}）", file=sys.stderr)
            failed.append(code)
    return out


def save_rows(supabase: Any, rows: list[dict[str, Any]], failed: list[str]) -> int:
    """rows を 500 行ずつ upsert し、保存した件数を返す。

    まとめて失敗したときは 1 行ずつやり直し、失敗した銘柄を failed に足す。
    """
    saved = 0
    for part in _chunks(rows, UPSERT_CHUNK):
        try:
            supabase.table(TABLE).upsert(part, on_conflict="code,metric_date").execute()
            saved += len(part)
            continue
        except Exception as e:  # noqa: BLE001
            print(f"まとめての保存に失敗したため 1 行ずつやり直します（{type(e).__name__}）")
        for row in part:
            try:
                supabase.table(TABLE).upsert(row, on_conflict="code,metric_date").execute()
                saved += 1
            except Exception as e:  # noqa: BLE001
                print(f"{row['code']}: 保存に失敗しました（{type(e).__name__}）", file=sys.stderr)
                failed.append(row["code"])
    return saved


def run(supabase: Any, metric_date: str) -> list[str]:
    """対象銘柄の指標を保存し、失敗した銘柄コードを返す。"""
    started = time.monotonic()
    failed: list[str] = []
    rows: list[dict[str, Any]] = []
    for part in _chunks(target_codes(supabase, metric_date), CODE_CHUNK):
        try:
            rows.extend(build_rows(supabase, part, metric_date, failed))
        except Exception as e:  # noqa: BLE001
            print(
                f"{part[0]} ほか {len(part)} 銘柄: 読み込みに失敗しました（{type(e).__name__}）",
                file=sys.stderr,
            )
            failed.extend(part)
    saved = save_rows(supabase, rows, failed)
    elapsed = int(time.monotonic() - started)
    print(f"{saved} 銘柄を保存しました（対象日 {metric_date}、{elapsed} 秒）")
    return sorted(set(failed))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="EDINET の指標を計算して保存する")
    parser.add_argument("--date", help="対象日（YYYY-MM-DD）。省略時は metrics_daily の最新の日")
    args = parser.parse_args(argv)
    if args.date:
        dt.date.fromisoformat(args.date)

    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    metric_date = args.date or latest_metric_date(supabase)
    if not metric_date:
        print("metrics_daily に行が無いため、対象日がありません")
        return 0
    failed = run(supabase, metric_date)
    if failed:
        print("失敗した銘柄: " + ", ".join(failed))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
