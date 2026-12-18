"""EDINET の指標を、営業日ごとに metrics_edinet_daily へ保存する（python -m jpsc.edinet_daily）。

計算は edinet_metrics.calc_edinet_metrics を呼ぶだけ。M6 の試運転のあいだは metrics_daily に
書かないため、metrics_daily は対象銘柄の一覧と最新日を読むだけにする。
"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
from typing import Any

from jpsc.config import Config
from jpsc.edinet_metrics import calc_edinet_metrics, pick_balance
from jpsc.metrics.compute import PAGE_SIZE, fetch_financials

TABLE = "metrics_edinet_daily"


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


def fetch_close(supabase: Any, code: str, metric_date: str) -> float | None:
    """その日の終値。日足が無ければ None。"""
    res = (
        supabase.table("daily_prices")
        .select("close")
        .eq("code", code)
        .eq("trade_date", metric_date)
        .limit(1)
        .execute()
    )
    rows = res.data or []
    return rows[0].get("close") if rows else None


def fetch_balance(supabase: Any, code: str, metric_date: str) -> dict[str, Any] | None:
    """その日までに提出された balance_details のうち、期末日が最新の行。"""
    rows = _paged(
        lambda: (
            supabase.table("balance_details")
            .select("*")
            .eq("code", code)
            .order("period_end", desc=True)
        )
    )
    return pick_balance(rows, metric_date)  # type: ignore[return-value]


def fetch_holders(
    supabase: Any, code: str, metric_date: str
) -> tuple[list[dict[str, Any]], str | None]:
    """その日までに提出された書類のうち as_of が最新の書類の行と、その doc_id。

    shareholders には提出日が無いため、edinet_documents.submitted_at で判定する。
    """
    rows = _paged(
        lambda: (
            supabase.table("shareholders")
            .select("*")
            .eq("code", code)
            .order("as_of", desc=True)
            .order("id")
        )
    )
    if not rows:
        return [], None
    doc_ids = sorted({r["doc_id"] for r in rows})
    docs = (
        supabase.table("edinet_documents")
        .select("doc_id,submitted_at")
        .in_("doc_id", doc_ids)
        .execute()
        .data
        or []
    )
    visible = {
        d["doc_id"]
        for d in docs
        if d.get("submitted_at") and str(d["submitted_at"])[:10] <= metric_date
    }
    usable = [r for r in rows if r["doc_id"] in visible]
    if not usable:
        return [], None
    best = max(usable, key=lambda r: (str(r["as_of"]), r["doc_id"]))
    chosen = [r for r in usable if r["doc_id"] == best["doc_id"]]
    return chosen, best["doc_id"]


def build_row(supabase: Any, code: str, metric_date: str) -> dict[str, Any]:
    """metrics_edinet_daily に保存する 1 行を作る。"""
    close = fetch_close(supabase, code, metric_date)
    latest, fy = fetch_financials(supabase, code, metric_date)
    balance = fetch_balance(supabase, code, metric_date)
    holders, holders_doc_id = fetch_holders(supabase, code, metric_date)
    metrics = calc_edinet_metrics(close, latest, fy, balance, holders)
    return {
        "code": code,
        "metric_date": metric_date,
        **metrics,
        "balance_doc_id": balance["doc_id"] if balance else None,
        "holders_doc_id": holders_doc_id,
    }


def run(supabase: Any, metric_date: str) -> list[str]:
    """対象銘柄の指標を保存し、失敗した銘柄コードを返す。"""
    failed: list[str] = []
    for code in target_codes(supabase, metric_date):
        try:
            row = build_row(supabase, code, metric_date)
            supabase.table(TABLE).upsert(row, on_conflict="code,metric_date").execute()
        except Exception as e:  # noqa: BLE001 - 中身は出さず、型名と銘柄だけ残す
            print(f"{code}: 保存に失敗しました（{type(e).__name__}）", file=sys.stderr)
            failed.append(code)
    return failed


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
