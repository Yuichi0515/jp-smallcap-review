"""上場銘柄一覧（/equities/master）を stocks テーブルに取り込む。"""

from __future__ import annotations

import argparse
import datetime as dt
from typing import Any

from jpsc.config import Config
from jpsc.jquants import JQuantsClient, JQuantsConfig


def to_row(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "code": item["Code"],
        "name": item["CoName"],
        "market": item.get("MktNm"),
        "sector": item.get("S33Nm"),
        "updated_at": dt.datetime.now(dt.UTC).isoformat(),
    }


def ingest_stocks(jq: JQuantsClient, supabase: Any, date: str | None = None) -> int:
    """銘柄一覧を取得して upsert し、件数を返す。"""
    items = jq.get("/equities/master", {"date": date} if date else {})
    rows = [to_row(i) for i in items]
    if rows:
        supabase.table("stocks").upsert(rows, on_conflict="code").execute()
    return len(rows)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="銘柄一覧を取り込む")
    parser.add_argument("--date", help="対象日（YYYY-MM-DD）")
    args = parser.parse_args(argv)
    if args.date:
        dt.date.fromisoformat(args.date)

    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    jq = JQuantsClient(JQuantsConfig.from_env())
    print(f"{ingest_stocks(jq, supabase, args.date)} 件の銘柄を取り込みました")


if __name__ == "__main__":
    main()
