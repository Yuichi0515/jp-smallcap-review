"""株価日足（/equities/bars/daily）を daily_prices テーブルに取り込む。"""

from __future__ import annotations

import argparse
import datetime as dt
import re
import sys
from typing import Any

from jpsc.config import Config
from jpsc.jquants import JQuantsClient, JQuantsConfig, JQuantsHTTPError

CHUNK_SIZE = 500
PAGE_SIZE = 1000


def _num(value: Any) -> int | float | None:
    """数値文字列を数にする。null（取引なし）は None のまま返す。"""
    if value is None or value == "":
        return None
    number = float(value)
    return int(number) if number.is_integer() else number


def to_row(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "code": item["Code"],
        "trade_date": item["Date"],
        "open": _num(item.get("O")),
        "high": _num(item.get("H")),
        "low": _num(item.get("L")),
        "close": _num(item.get("C")),
        "volume": _num(item.get("Vo")),
        "turnover": _num(item.get("Va")),
    }


def known_codes(supabase: Any) -> set[str]:
    """stocks にある銘柄コードを、1,000 件ずつ全件読む。"""
    codes: set[str] = set()
    start = 0
    while True:
        res = supabase.table("stocks").select("code").range(start, start + PAGE_SIZE - 1).execute()
        data = res.data or []
        codes.update(r["code"] for r in data)
        if len(data) < PAGE_SIZE:
            return codes
        start += PAGE_SIZE


def ingest_day(jq: JQuantsClient, supabase: Any, date: str, codes: set[str] | None = None) -> int:
    """1 日分の日足を upsert し、保存した件数を返す。stocks に無い銘柄はスキップする。"""
    known = known_codes(supabase) if codes is None else codes
    items = jq.get("/equities/bars/daily", {"date": date})
    rows = [to_row(i) for i in items if i["Code"] in known]
    skipped = len(items) - len(rows)
    if skipped:
        print(f"{date}: stocks に無い銘柄を {skipped} 件スキップしました")
    for i in range(0, len(rows), CHUNK_SIZE):
        supabase.table("daily_prices").upsert(
            rows[i : i + CHUNK_SIZE], on_conflict="code,trade_date"
        ).execute()
    return len(rows)


_COVERED = re.compile(r"covers the following dates: (\d{4}-\d{2}-\d{2}) ~ (\d{4}-\d{2}-\d{2})")


def business_days(jq: JQuantsClient, start: str, end: str) -> list[str]:
    """期間内の営業日（HolDiv が 0 以外）を日付順で返す。

    契約の範囲（Free は直近の約 2 年で、日々ずれる）を超えた期間を指定すると
    API が 400 で範囲を返すため、その範囲に切り詰めて 1 回だけ取り直す。
    """
    try:
        cal = jq.get("/markets/calendar", {"from": start, "to": end})
    except JQuantsHTTPError as e:
        m = _COVERED.search(str(e))
        if not m:
            raise
        lo, hi = max(start, m.group(1)), min(end, m.group(2))
        if lo > hi:
            raise
        print(f"契約の範囲に合わせて期間を {lo} ～ {hi} に切り詰めます（指定: {start} ～ {end}）")
        cal = jq.get("/markets/calendar", {"from": lo, "to": hi})
    return sorted(c["Date"] for c in cal if str(c.get("HolDiv")) != "0")


def ingest_range(jq: JQuantsClient, supabase: Any, start: str, end: str) -> list[str]:
    """期間内の営業日を 1 日ずつ取り込む。失敗した日付の一覧を返す。"""
    codes = known_codes(supabase)
    failed: list[str] = []
    for day in business_days(jq, start, end):
        try:
            n = ingest_day(jq, supabase, day, codes)
        except Exception as e:  # noqa: BLE001 - 1 日の失敗で全体を止めず、日付を残す
            print(f"{day}: 失敗しました（{type(e).__name__}）")
            failed.append(day)
            continue
        print(f"{day}: {n} 件")
    return failed


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="株価日足を取り込む")
    parser.add_argument("--date", help="対象日（YYYY-MM-DD）")
    parser.add_argument("--from", dest="start", help="開始日（YYYY-MM-DD）")
    parser.add_argument("--to", dest="end", help="終了日（YYYY-MM-DD）")
    args = parser.parse_args(argv)
    if args.date and (args.start or args.end):
        parser.error("--date と --from/--to は同時に指定できません")
    if not args.date and not (args.start and args.end):
        parser.error("--date か、--from と --to の両方を指定してください")
    for value in (args.date, args.start, args.end):
        if value:
            dt.date.fromisoformat(value)

    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    jq = JQuantsClient(JQuantsConfig.from_env())

    if args.date:
        print(f"{ingest_day(jq, supabase, args.date)} 件の日足を取り込みました")
        return
    failed = ingest_range(jq, supabase, args.start, args.end)
    if failed:
        print("失敗した日付: " + ", ".join(failed))
        sys.exit(1)


if __name__ == "__main__":
    main()
