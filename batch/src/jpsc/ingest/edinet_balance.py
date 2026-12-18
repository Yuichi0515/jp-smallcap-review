"""有報・半期報告書の CSV から有利子負債と棚卸資産を取り出し、balance_details に保存する。"""

from __future__ import annotations

import argparse
import datetime as dt
from typing import Any

from jpsc.config import Config
from jpsc.edinet import EdinetClient, EdinetConfig
from jpsc.edinet_balance import extract_balance
from jpsc.edinet_csv import read_csv_zip
from jpsc.edinet_period import NO_PERIOD_END_MESSAGE, PeriodEndMissingError, resolve_period_end

# 有報、訂正有報、半期報告書、訂正半期報告書
DOC_TYPES = ["120", "130", "160", "170"]
# process_error に入れるエラー本文の最大文字数
MAX_ERROR_CHARS = 500
# Supabase（PostgREST）が 1 回の select で返す最大行数
PAGE_SIZE = 1000


def _parse(value: str | None) -> dt.datetime | None:
    return None if not value else dt.datetime.fromisoformat(value)


def pending_documents(
    supabase: Any, limit: int, retry_errors: bool = False
) -> list[dict[str, Any]]:
    """未処理の書類を、提出の古い順に最大 limit 件返す。

    retry_errors のときは、未処理ではなく、process_error に period_end を含む書類を返す。
    """
    query = (
        supabase.table("edinet_documents")
        .select("doc_id,code,doc_type_code,period_end,submitted_at")
        .in_("doc_type_code", DOC_TYPES)
        .not_.is_("code", "null")
        .eq("csv_flag", True)
    )
    if retry_errors:
        query = query.like("process_error", "%period_end%")
    else:
        query = query.is_("processed_at", "null")
    # ページをまたいでも順序がぶれないよう、同じ提出日時は doc_id で決める
    query = query.order("submitted_at").order("doc_id")
    rows: list[dict[str, Any]] = []
    while len(rows) < limit:
        start = len(rows)
        end = start + min(PAGE_SIZE, limit - start) - 1
        data = query.range(start, end).execute().data or []
        rows.extend(data)
        if len(data) < PAGE_SIZE:
            break
    return rows[:limit]


def _is_newer_or_same(supabase: Any, code: str, period_end: str, submitted_at: str | None) -> bool:
    """保存済みの行より新しい（または同じ）提出なら True。古い書類では上書きしない。"""
    res = (
        supabase.table("balance_details")
        .select("submitted_at")
        .eq("code", code)
        .eq("period_end", period_end)
        .execute()
    )
    if not res.data:
        return True
    existing = _parse(res.data[0].get("submitted_at"))
    new = _parse(submitted_at)
    if existing is None:
        return True
    return new is not None and new >= existing


def process_document(client: EdinetClient, supabase: Any, doc: dict[str, Any]) -> bool:
    """1 件を処理する。保存したら True、古い書類で見送ったら False。

    失敗は例外。期末日がどこにも無いときは PeriodEndMissingError。
    """
    rows = read_csv_zip(client.download_csv(doc["doc_id"]))
    period_end = resolve_period_end(doc, rows)
    balance = extract_balance(rows, doc["doc_type_code"])
    if not _is_newer_or_same(supabase, doc["code"], period_end, doc.get("submitted_at")):
        return False
    supabase.table("balance_details").upsert(
        {
            "code": doc["code"],
            "period_end": period_end,
            "doc_id": doc["doc_id"],
            "doc_type_code": doc["doc_type_code"],
            "consolidated": balance.consolidated,
            "interest_bearing_debt": balance.interest_bearing_debt,
            "debt_items": balance.debt_items,
            "inventories": balance.inventories,
            "total_assets": balance.total_assets,
            "submitted_at": doc.get("submitted_at"),
        },
        on_conflict="code,period_end",
    ).execute()
    return True


def _mark(supabase: Any, doc_id: str, error: str | None) -> None:
    now = dt.datetime.now(dt.UTC).isoformat()
    supabase.table("edinet_documents").update({"processed_at": now, "process_error": error}).eq(
        "doc_id", doc_id
    ).execute()


def run(
    client: EdinetClient, supabase: Any, limit: int, retry_errors: bool = False
) -> tuple[int, int]:
    """未処理の書類を処理し、(成功, 失敗) の件数を返す。期末日が無い書類は対象外で、どちらにも数えない。"""
    ok = failed = 0
    for doc in pending_documents(supabase, limit, retry_errors):
        error = None
        try:
            process_document(client, supabase, doc)
            ok += 1
        except PeriodEndMissingError:
            error = NO_PERIOD_END_MESSAGE
            print(f"{doc['doc_id']}: {NO_PERIOD_END_MESSAGE}")
        except Exception as e:  # noqa: BLE001 - 1 件の失敗で止めず、理由を残して次へ進む
            error = f"{type(e).__name__}: {e}"[:MAX_ERROR_CHARS]
            failed += 1
            print(f"{doc['doc_id']}: 失敗しました（{error}）")
        _mark(supabase, doc["doc_id"], error)
    return ok, failed


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description="有報・半期報告書から有利子負債と棚卸資産を取り込む"
    )
    parser.add_argument("--limit", type=int, default=200, help="処理する書類の最大件数")
    parser.add_argument(
        "--retry-errors",
        action="store_true",
        help="process_error に period_end が入っている書類を、処理済みでも再処理する",
    )
    args = parser.parse_args(argv)
    if args.limit < 1:
        parser.error("--limit は 1 以上にしてください")

    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    client = EdinetClient(EdinetConfig.from_env())
    ok, failed = run(client, supabase, args.limit, args.retry_errors)
    print(f"{ok} 件を保存し、{failed} 件が失敗しました")


if __name__ == "__main__":
    main()
