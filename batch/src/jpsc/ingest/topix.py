"""TOPIX 指数四本値（/indices/bars/daily/topix）を index_prices テーブルに取り込む。"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
from typing import Any

from jpsc.config import Config
from jpsc.jquants import JQuantsClient, JQuantsConfig, JQuantsHTTPError

INDEX_CODE = "TOPIX"
CHUNK_SIZE = 500
PAGE_SIZE = 1000


def _num(value: Any) -> int | float | None:
    if value is None or value == "":
        return None
    number = float(value)
    return int(number) if number.is_integer() else number


def to_row(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "index_code": INDEX_CODE,
        "trade_date": item["Date"],
        "open": _num(item.get("O")),
        "high": _num(item.get("H")),
        "low": _num(item.get("L")),
        "close": _num(item.get("C")),
    }


def ingest_topix(jq: JQuantsClient, supabase: Any, start: str, end: str) -> int:
    """期間の TOPIX を (index_code, trade_date) で upsert し、保存した件数を返す。"""
    items = jq.get("/indices/bars/daily/topix", {"from": start, "to": end})
    rows = [to_row(i) for i in items]
    for i in range(0, len(rows), CHUNK_SIZE):
        supabase.table("index_prices").upsert(
            rows[i : i + CHUNK_SIZE], on_conflict="index_code,trade_date"
        ).execute()
    return len(rows)


def load_topix(supabase: Any, start: str, end: str) -> dict[str, float]:
    """期間の TOPIX の {営業日: 終値} を返す。終値が無い日は含めない。"""
    closes: dict[str, float] = {}
    offset = 0
    while True:
        res = (
            supabase.table("index_prices")
            .select("trade_date,close")
            .eq("index_code", INDEX_CODE)
            .gte("trade_date", start)
            .lte("trade_date", end)
            .order("trade_date")
            .range(offset, offset + PAGE_SIZE - 1)
            .execute()
        )
        data = res.data or []
        for r in data:
            if r.get("close") is not None:
                closes[r["trade_date"]] = float(r["close"])
        if len(data) < PAGE_SIZE:
            return closes
        offset += PAGE_SIZE


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="TOPIX の日々の終値を取り込む")
    parser.add_argument("--from", dest="start", required=True, help="開始日（YYYY-MM-DD）")
    parser.add_argument("--to", dest="end", required=True, help="終了日（YYYY-MM-DD）")
    args = parser.parse_args(argv)
    dt.date.fromisoformat(args.start)
    dt.date.fromisoformat(args.end)

    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    jq = JQuantsClient(JQuantsConfig.from_env())
    try:
        n = ingest_topix(jq, supabase, args.start, args.end)
    except JQuantsHTTPError as e:
        # 本文は JQuantsClient 側で鍵を伏せてある。1 行だけ出す
        reason = str(e).splitlines()[0]
        print(f"TOPIX を取り込めませんでした（プランの対象外かもしれません）: {reason}")
        sys.exit(1)
    print(f"{n} 件の TOPIX を取り込みました")


if __name__ == "__main__":
    main()
