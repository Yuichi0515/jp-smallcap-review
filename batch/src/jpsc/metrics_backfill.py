"""過去の営業日の指標（metrics_daily）をまとめて計算して保存するコマンド。

銘柄ごとに日足と決算を 1 回だけ読み、期間内の全営業日の行を `build_row` で作る。
1 日ずつ `compute_and_save` を呼ぶ方式（Batch replay）より、読む回数が大きく減る。
"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
import time
from typing import Any

from jpsc.config import Config
from jpsc.ingest import prices as ingest_prices
from jpsc.metrics.compute import PAGE_SIZE, PRICE_DAYS, build_row, max_market_cap_from_env

UPSERT_CHUNK = 500
CODE_ATTEMPTS = 3  # 1 銘柄あたりの試行回数
RETRY_WAIT_SEC = 2.0


def read_prices(
    supabase: Any, code: str, start: str, end: str, page_size: int = PAGE_SIZE
) -> list[dict[str, Any]]:
    """end までの日足を新しい方から読み、start より前を PRICE_DAYS 本そろえたところで止める。

    古い順で返す。
    """
    rows: list[dict[str, Any]] = []
    before_start = 0
    offset = 0
    while before_start < PRICE_DAYS:
        res = (
            supabase.table("daily_prices")
            .select("trade_date,close,volume,turnover")
            .eq("code", code)
            .lte("trade_date", end)
            .order("trade_date", desc=True)
            .range(offset, offset + page_size - 1)
            .execute()
        )
        data = res.data or []
        rows.extend(data)
        before_start += sum(1 for r in data if r["trade_date"] < start)
        if len(data) < page_size:
            break
        offset += page_size
    rows.reverse()
    return rows


def read_financials(supabase: Any, code: str, page_size: int = PAGE_SIZE) -> list[dict[str, Any]]:
    """その銘柄の決算を全件、開示日の古い順で読む。"""
    rows: list[dict[str, Any]] = []
    offset = 0
    while True:
        res = (
            supabase.table("financial_statements")
            .select("*")
            .eq("code", code)
            .order("disclosed_date", desc=False)
            .range(offset, offset + page_size - 1)
            .execute()
        )
        data = res.data or []
        rows.extend(data)
        if len(data) < page_size:
            return rows
        offset += page_size


def pick_financials(
    fins: list[dict[str, Any]], metric_date: str
) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """metric_date までに開示された決算から、最新の開示と FY の新しい 2 件を選ぶ。

    `fetch_financials` と同じ選び方。fins は開示日の古い順。
    """
    visible = [f for f in fins if f["disclosed_date"] <= metric_date]
    latest = visible[-1] if visible else None
    fy = [f for f in visible if f.get("period_type") == "FY"][-2:]
    fy.reverse()
    return latest, fy


def build_rows(
    code: str,
    prices: list[dict[str, Any]],
    fins: list[dict[str, Any]],
    start: str,
    end: str,
    max_market_cap: float,
) -> list[dict[str, Any]]:
    """期間内の営業日ごとの行を作る。時価総額が上限以上の行は含めない。"""
    rows: list[dict[str, Any]] = []
    for i, p in enumerate(prices):
        d = p["trade_date"]
        if d < start or d > end:
            continue
        window = prices[max(0, i + 1 - PRICE_DAYS) : i + 1]
        latest, fy = pick_financials(fins, d)
        row = build_row(code, d, window, latest, fy)
        if row["market_cap"] is not None and row["market_cap"] >= max_market_cap:
            continue
        rows.append(row)
    return rows


def _rows_for_code(
    supabase: Any, code: str, start: str, end: str, max_market_cap: float
) -> list[dict[str, Any]]:
    prices = read_prices(supabase, code, start, end)
    fins = read_financials(supabase, code)
    return build_rows(code, prices, fins, start, end, max_market_cap)


def _save(supabase: Any, rows: list[dict[str, Any]]) -> None:
    for i in range(0, len(rows), UPSERT_CHUNK):
        supabase.table("metrics_daily").upsert(
            rows[i : i + UPSERT_CHUNK], on_conflict="code,metric_date"
        ).execute()


def _process_code(supabase: Any, code: str, start: str, end: str, max_market_cap: float) -> int:
    """1 銘柄を再試行つきで処理し、保存した件数を返す。"""
    for attempt in range(1, CODE_ATTEMPTS + 1):
        try:
            rows = _rows_for_code(supabase, code, start, end, max_market_cap)
            _save(supabase, rows)
            return len(rows)
        except Exception:  # 通信の切断などは再試行する
            if attempt == CODE_ATTEMPTS:
                raise
            time.sleep(RETRY_WAIT_SEC * attempt)
    return 0  # pragma: no cover


def backfill(supabase: Any, start: str, end: str, max_market_cap: float | None = None) -> int:
    """期間の指標をまとめて保存し、終了コードを返す（失敗した銘柄があれば 1）。"""
    limit = max_market_cap_from_env() if max_market_cap is None else max_market_cap
    saved = 0
    failed: list[str] = []
    for code in sorted(ingest_prices.known_codes(supabase)):
        try:
            saved += _process_code(supabase, code, start, end, limit)
        except Exception as e:  # noqa: BLE001 - 例外の中身は出さず、型名と銘柄だけ残す
            print(f"{code}: 指標の保存に失敗しました（{type(e).__name__}）", file=sys.stderr)
            failed.append(code)
    print(f"metrics_daily に {saved} 件を書きました（{start}〜{end}）")
    if failed:
        print(f"失敗した銘柄: {len(failed)} 件", file=sys.stderr)
        return 1
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="過去の指標をまとめて計算して保存する")
    parser.add_argument("--from", dest="start", required=True, help="開始日（YYYY-MM-DD）")
    parser.add_argument("--to", dest="end", required=True, help="終了日（YYYY-MM-DD）")
    args = parser.parse_args(argv)
    start = dt.date.fromisoformat(args.start).isoformat()
    end = dt.date.fromisoformat(args.end).isoformat()
    if start > end:
        parser.error("--from は --to 以前の日にしてください")

    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    return backfill(supabase, start, end)


if __name__ == "__main__":
    sys.exit(main())
