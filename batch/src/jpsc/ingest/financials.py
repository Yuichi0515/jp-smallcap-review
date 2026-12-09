"""財務情報サマリー（/fins/summary）を financial_statements テーブルに取り込む。"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
from typing import Any

from jpsc.config import Config
from jpsc.ingest.prices import business_days, known_codes
from jpsc.jquants import JQuantsClient, JQuantsConfig

CHUNK_SIZE = 500
# 失敗ログに入れるエラー本文の最大文字数
MAX_ERROR_CHARS = 500

# financial_statements の列名 -> 応答のフィールド名（数値）
NUMERIC_FIELDS = {
    "sales": "Sales",
    "op_income": "OP",
    "ordinary_income": "OdP",
    "net_profit": "NP",
    "total_assets": "TA",
    "equity": "Eq",
    "shareholders_equity": "ShEq",
    "cash_eq": "CashEq",
    "cfo": "CFO",
    "shares_outstanding": "ShOutFY",
    "treasury_shares": "TrShFY",
    "forecast_sales": "FSales",
    "forecast_op_income": "FOP",
    "forecast_net_profit": "FNP",
    "dividend_annual": "DivAnn",
    "forecast_dividend_annual": "FDivAnn",
    "payout_ratio": "PayoutRatioAnn",
}


def _num(value: Any) -> int | float | None:
    """数値文字列を数にする。空文字や null は None にする。"""
    if value is None or value == "":
        return None
    number = float(value)
    return int(number) if number.is_integer() else number


def _text(value: Any) -> str | None:
    return None if value is None or value == "" else str(value)


def to_row(item: dict[str, Any]) -> dict[str, Any]:
    row: dict[str, Any] = {
        "code": item["Code"],
        "disclosed_date": item["DiscDate"],
        "period_type": item["CurPerType"],
        "disc_no": _text(item.get("DiscNo")),
        "doc_type": _text(item.get("DocType")),
        "period_end": _text(item.get("CurPerEn")),
        "fiscal_year_end": _text(item.get("CurFYEn")),
        "raw": item,
    }
    for column, field in NUMERIC_FIELDS.items():
        row[column] = _num(item.get(field))
    return row


def dedupe(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """同じ銘柄・開示日・期間種別は、DiscNo が大きい（新しい）方だけ残す。"""
    best: dict[tuple[str, str, str], dict[str, Any]] = {}
    for row in rows:
        key = (row["code"], row["disclosed_date"], row["period_type"])
        current = best.get(key)
        if current is None or (row["disc_no"] or "") > (current["disc_no"] or ""):
            best[key] = row
    return list(best.values())


def ingest_day(jq: JQuantsClient, supabase: Any, date: str, codes: set[str] | None = None) -> int:
    """1 日分の財務情報を upsert し、保存した件数を返す。stocks に無い銘柄はスキップする。"""
    known = known_codes(supabase) if codes is None else codes
    items = jq.get("/fins/summary", {"date": date})
    targets = [i for i in items if i["Code"] in known]
    skipped = len(items) - len(targets)
    if skipped:
        print(f"{date}: stocks に無い銘柄を {skipped} 件スキップしました")
    rows = dedupe([to_row(i) for i in targets])
    for i in range(0, len(rows), CHUNK_SIZE):
        supabase.table("financial_statements").upsert(
            rows[i : i + CHUNK_SIZE], on_conflict="code,disclosed_date,period_type"
        ).execute()
    return len(rows)


def ingest_range(jq: JQuantsClient, supabase: Any, start: str, end: str) -> list[str]:
    """期間内の営業日を 1 日ずつ取り込む。失敗した日付の一覧を返す。"""
    codes = known_codes(supabase)
    failed: list[str] = []
    for day in business_days(jq, start, end):
        try:
            n = ingest_day(jq, supabase, day, codes)
        except Exception as e:  # noqa: BLE001 - 1 日の失敗で全体を止めず、日付を残す
            print(f"{day}: 失敗しました（{type(e).__name__}: {str(e)[:MAX_ERROR_CHARS]}）")
            failed.append(day)
            continue
        print(f"{day}: {n} 件")
    return failed


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="財務情報サマリーを取り込む")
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
        print(f"{ingest_day(jq, supabase, args.date)} 件の財務情報を取り込みました")
        return
    failed = ingest_range(jq, supabase, args.start, args.end)
    if failed:
        print("失敗した日付: " + ", ".join(failed))
        sys.exit(1)


if __name__ == "__main__":
    main()
