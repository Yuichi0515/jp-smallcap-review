"""EDINET の書類一覧を edinet_documents と edinet_codes に取り込む。"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
from typing import Any

from jpsc.config import Config
from jpsc.edinet import EdinetClient, EdinetConfig
from jpsc.ingest.prices import known_codes

CHUNK_SIZE = 500
# 失敗ログに入れるエラー本文の最大文字数
MAX_ERROR_CHARS = 500
# 保存する書類種別: 有報、訂正有報、半期報告書、訂正半期報告書、大量保有報告書、変更報告書
TARGET_DOC_TYPES = {"120", "130", "160", "170", "350", "360"}
JST = dt.timezone(dt.timedelta(hours=9))


def _text(value: Any) -> str | None:
    return None if value is None or value == "" else str(value)


def _submitted_at(value: Any) -> str | None:
    """'2026-12-15 15:30' を日本時間の ISO 8601 にする。"""
    text = _text(value)
    if text is None:
        return None
    return dt.datetime.fromisoformat(text).replace(tzinfo=JST).isoformat()


def to_row(item: dict[str, Any], file_date: str, known: set[str]) -> dict[str, Any]:
    """processed_at と process_error は入れない（upsert で上書きしないため）。"""
    sec_code = _text(item.get("secCode"))
    csv_flag = _text(item.get("csvFlag"))
    return {
        "doc_id": item["docID"],
        "edinet_code": _text(item.get("edinetCode")),
        "sec_code": sec_code,
        "code": sec_code if sec_code in known else None,
        "issuer_edinet_code": _text(item.get("issuerEdinetCode")),
        "doc_type_code": item["docTypeCode"],
        "filer_name": _text(item.get("filerName")),
        "period_start": _text(item.get("periodStart")),
        "period_end": _text(item.get("periodEnd")),
        "submitted_at": _submitted_at(item.get("submitDateTime")),
        "doc_description": _text(item.get("docDescription")),
        "withdrawal_status": _text(item.get("withdrawalStatus")),
        "csv_flag": None if csv_flag is None else csv_flag == "1",
        "file_date": file_date,
    }


def _chunked_upsert(supabase: Any, table: str, rows: list[dict[str, Any]], key: str) -> None:
    for i in range(0, len(rows), CHUNK_SIZE):
        supabase.table(table).upsert(rows[i : i + CHUNK_SIZE], on_conflict=key).execute()


def ingest_day(
    client: EdinetClient, supabase: Any, date: str, known: set[str] | None = None
) -> int:
    """1 日分の書類一覧を upsert し、保存した書類の件数を返す。"""
    stock_codes = known_codes(supabase) if known is None else known
    items = client.list_documents(date)
    targets = [
        i
        for i in items
        if i.get("docTypeCode") in TARGET_DOC_TYPES and str(i.get("withdrawalStatus")) == "0"
    ]
    docs = {r["doc_id"]: r for r in (to_row(i, date, stock_codes) for i in targets)}
    now = dt.datetime.now(dt.UTC).isoformat()
    codes = {
        r["edinet_code"]: {
            "edinet_code": r["edinet_code"],
            "code": r["sec_code"],
            "updated_at": now,
        }
        for r in docs.values()
        if r["sec_code"] and r["edinet_code"]
    }
    _chunked_upsert(supabase, "edinet_documents", list(docs.values()), "doc_id")
    _chunked_upsert(supabase, "edinet_codes", list(codes.values()), "edinet_code")
    return len(docs)


def calendar_days(start: str, end: str) -> list[str]:
    """開始日から終了日まで、暦日を 1 日ずつ（土日も含む）。"""
    first, last = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    return [(first + dt.timedelta(days=n)).isoformat() for n in range((last - first).days + 1)]


def ingest_range(client: EdinetClient, supabase: Any, start: str, end: str) -> list[str]:
    """期間内の暦日を 1 日ずつ取り込む。失敗した日付の一覧を返す。"""
    known = known_codes(supabase)
    failed: list[str] = []
    for day in calendar_days(start, end):
        try:
            n = ingest_day(client, supabase, day, known)
        except Exception as e:  # noqa: BLE001 - 1 日の失敗で全体を止めず、日付を残す
            print(f"{day}: 失敗しました（{type(e).__name__}: {str(e)[:MAX_ERROR_CHARS]}）")
            failed.append(day)
            continue
        print(f"{day}: {n} 件")
    return failed


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="EDINET の書類一覧を取り込む")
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
    client = EdinetClient(EdinetConfig.from_env())

    if args.date:
        print(f"{ingest_day(client, supabase, args.date)} 件の書類を取り込みました")
        return
    failed = ingest_range(client, supabase, args.start, args.end)
    if failed:
        print("失敗した日付: " + ", ".join(failed))
        sys.exit(1)


if __name__ == "__main__":
    main()
