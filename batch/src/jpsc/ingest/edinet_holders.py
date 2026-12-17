"""有価証券報告書の CSV から大株主と役員を取り出し、shareholders に保存する。"""

from __future__ import annotations

import argparse
import sys
from typing import Any

from jpsc.config import Config
from jpsc.edinet import EdinetClient, EdinetConfig
from jpsc.edinet_csv import read_csv_zip
from jpsc.edinet_holders import parse_holders
from jpsc.edinet_period import NO_PERIOD_END_MESSAGE, PeriodEndMissingError, resolve_period_end

PAGE_SIZE = 1000
# 失敗ログに入れるエラー本文の最大文字数
MAX_ERROR_CHARS = 500
# 有価証券報告書、訂正有価証券報告書（半期報告書は役員の状況が無いため対象外）
DOC_TYPES = ["120", "130"]


def _pages(query: Any) -> list[dict[str, Any]]:
    """range で 1,000 件ずつ全件読む。"""
    rows: list[dict[str, Any]] = []
    start = 0
    while True:
        data = query.range(start, start + PAGE_SIZE - 1).execute().data or []
        rows.extend(data)
        if len(data) < PAGE_SIZE:
            return rows
        start += PAGE_SIZE


def pending_documents(supabase: Any, limit: int) -> list[dict[str, Any]]:
    """shareholders にまだ doc_id が無い有報を、提出の古い順に最大 limit 件返す。

    同じ (code, as_of) で提出の新しい書類がすでに保存されているときは、
    古い書類を未処理に戻さない（訂正で行が消えた古い doc_id の再処理を防ぐ）。
    """
    saved = _pages(supabase.table("shareholders").select("doc_id,code,as_of"))
    done = {r["doc_id"] for r in saved}
    docs = _pages(
        supabase.table("edinet_documents")
        .select("doc_id,code,period_end,submitted_at")
        .in_("doc_type_code", DOC_TYPES)
        .eq("csv_flag", True)
        .order("submitted_at")
        .order("doc_id")
    )

    def order_key(d: dict[str, Any]) -> tuple[str, str]:
        return (d.get("submitted_at") or "", d["doc_id"])

    by_id = {d["doc_id"]: d for d in docs}
    # (code, as_of) ごとに、保存済みの書類のうち提出が最も新しいものの順序
    latest_saved: dict[tuple[Any, Any], tuple[str, str]] = {}
    for r in saved:
        d = by_id.get(r["doc_id"])
        key = (r["code"], r["as_of"])
        if d is not None and order_key(d) > latest_saved.get(key, ("", "")):
            latest_saved[key] = order_key(d)
    pending = [
        d
        for d in docs
        if d.get("code")
        and d["doc_id"] not in done
        and order_key(d) > latest_saved.get((d["code"], d.get("period_end")), ("", ""))
    ]
    return pending[:limit]


def save_document(client: EdinetClient, supabase: Any, doc: dict[str, Any]) -> int:
    """1 件の書類を読み、同じ (code, as_of) の行を消してから入れ直す。保存した行数を返す。

    期末日がどこにも無いときは PeriodEndMissingError（保存しない）。
    """
    csv_rows = read_csv_zip(client.download_csv(doc["doc_id"]))
    period_end = resolve_period_end(doc, csv_rows)
    holders = parse_holders(csv_rows)
    rows = [
        {
            "code": doc["code"],
            "as_of": period_end,
            "doc_id": doc["doc_id"],
            "rank": h.rank,
            "holder_name": h.holder_name,
            "shares": h.shares,
            "ratio": h.ratio,
            "is_officer": h.is_officer,
            "officer_title": h.officer_title,
        }
        for h in holders
    ]
    # 訂正報告書は、古い書類の行を新しい書類の行で置き換える。
    # delete のあとに insert が失敗しても、doc_id が shareholders に無いので次の実行で再処理される。
    table = supabase.table("shareholders")
    table.delete().eq("code", doc["code"]).eq("as_of", period_end).execute()
    if rows:
        supabase.table("shareholders").insert(rows).execute()
    return len(rows)


def ingest(client: EdinetClient, supabase: Any, limit: int) -> list[str]:
    """未処理の書類を順に保存する。失敗した doc_id の一覧を返す。"""
    failed: list[str] = []
    for doc in pending_documents(supabase, limit):
        try:
            n = save_document(client, supabase, doc)
        except PeriodEndMissingError:
            print(f"{doc['doc_id']}: {NO_PERIOD_END_MESSAGE}")
            continue
        except Exception as e:  # noqa: BLE001 - 1 件の失敗で全体を止めず、doc_id を残す
            print(
                f"{doc['doc_id']}: 失敗しました（{type(e).__name__}: {str(e)[:MAX_ERROR_CHARS]}）"
            )
            failed.append(doc["doc_id"])
            continue
        print(f"{doc['doc_id']}: {n} 行")
    return failed


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="有報の大株主と役員を取り込む")
    parser.add_argument("--limit", type=int, default=200, help="1 回に処理する書類の最大件数")
    args = parser.parse_args(argv)
    if args.limit < 1:
        parser.error("--limit は 1 以上にしてください")

    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    client = EdinetClient(EdinetConfig.from_env())
    failed = ingest(client, supabase, args.limit)
    if failed:
        print("失敗した doc_id: " + ", ".join(failed))
        sys.exit(1)


if __name__ == "__main__":
    main()
