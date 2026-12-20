"""大量保有報告書・変更報告書の CSV から保有割合などを取り出し、large_holdings に保存する。"""

from __future__ import annotations

import argparse
import sys
from typing import Any

from jpsc.config import Config
from jpsc.edinet import EdinetClient, EdinetConfig
from jpsc.edinet_csv import read_csv_zip
from jpsc.edinet_large import Activist, match_activist, parse_large_holding

PAGE_SIZE = 1000
# 失敗ログに入れるエラー本文の最大文字数
MAX_ERROR_CHARS = 500
# 350: 大量保有報告書（変更報告書もこの種別）、360: 訂正大量保有報告書
DOC_TYPES = ["350", "360"]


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


def pending_documents(supabase: Any, limit: int) -> tuple[list[dict[str, Any]], int]:
    """large_holdings にまだ doc_id が無い書類を、提出の古い順に最大 limit 件返す。

    発行者の銘柄コード（doc["issuer_code"]）を付ける。edinet_codes で引けない、
    または stocks に無い書類は保存できないため対象から外し、その数を一緒に返す。
    """
    done = {r["doc_id"] for r in _pages(supabase.table("large_holdings").select("doc_id"))}
    codes = {
        r["edinet_code"]: r["code"]
        for r in _pages(supabase.table("edinet_codes").select("edinet_code,code"))
    }
    stocks = {r["code"] for r in _pages(supabase.table("stocks").select("code"))}
    docs = _pages(
        supabase.table("edinet_documents")
        .select("doc_id,issuer_edinet_code,doc_type_code,filer_name,submitted_at")
        .in_("doc_type_code", DOC_TYPES)
        .eq("csv_flag", True)
        .order("submitted_at")
        .order("doc_id")
    )
    pending: list[dict[str, Any]] = []
    unresolved = 0
    for d in docs:
        if d["doc_id"] in done:
            continue
        code = codes.get(d.get("issuer_edinet_code") or "")
        if code is None or code not in stocks:
            unresolved += 1
            continue
        pending.append({**d, "issuer_code": code})
    return pending[:limit], unresolved


def load_activists(supabase: Any) -> list[Activist]:
    rows = _pages(supabase.table("activists").select("id,name,aliases").order("id"))
    return [Activist(r["id"], r["name"], tuple(r.get("aliases") or ())) for r in rows]


def save_document(
    client: EdinetClient, supabase: Any, doc: dict[str, Any], activists: list[Activist]
) -> None:
    """1 件の書類を読み、large_holdings に 1 行保存する。"""
    if not doc.get("submitted_at"):
        raise ValueError("submitted_at がありません")
    filer_name = doc.get("filer_name") or ""
    values = parse_large_holding(read_csv_zip(client.download_csv(doc["doc_id"])))
    hit = match_activist(filer_name, activists)
    supabase.table("large_holdings").insert(
        {
            "doc_id": doc["doc_id"],
            "code": doc["issuer_code"],
            "filer_name": filer_name,
            "doc_type_code": doc["doc_type_code"],
            "ratio": values.ratio,
            "ratio_prev": values.ratio_prev,
            "purpose": values.purpose,
            "filed_at": doc["submitted_at"],
            "activist_id": hit.activist_id,
            "is_activist": hit.is_activist,
        }
    ).execute()


def ingest(client: EdinetClient, supabase: Any, limit: int) -> list[str]:
    """未処理の書類を順に保存する。失敗した doc_id の一覧を返す。"""
    docs, unresolved = pending_documents(supabase, limit)
    activists = load_activists(supabase)
    failed: list[str] = []
    saved = 0
    for doc in docs:
        try:
            save_document(client, supabase, doc, activists)
        except Exception as e:  # noqa: BLE001 - 1 件の失敗で全体を止めず、doc_id を残す
            print(
                f"{doc['doc_id']}: 失敗しました（{type(e).__name__}: {str(e)[:MAX_ERROR_CHARS]}）"
            )
            failed.append(doc["doc_id"])
            continue
        saved += 1
        print(f"{doc['doc_id']}: 保存しました")
    print(f"保存 {saved} 件、発行者の銘柄コードが引けず保存しなかった書類 {unresolved} 件")
    return failed


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="大量保有報告書を取り込む")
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
