"""有価証券報告書の CSV から会社の属性（上場日、創業社長、平均年齢）を取り出し、company_profiles に保存する。"""

from __future__ import annotations

import argparse
import sys
from typing import Any

from jpsc.config import Config
from jpsc.edinet import EdinetClient, EdinetConfig
from jpsc.edinet_csv import read_csv_zip
from jpsc.edinet_period import NO_PERIOD_END_MESSAGE, PeriodEndMissingError, resolve_period_end
from jpsc.edinet_profile import OFFICER_CAREER, Profile, parse_profile, president_contexts
from jpsc.ingest.edinet_holders import DOC_TYPES, MAX_ERROR_CHARS, _pages

# --inspect で探す要素 ID の一部
INSPECT_KEYWORDS = (
    "AverageAge",
    "CompanyHistory",
    "CareerSummary",
    "DirectorsAndCorporateAuditors",
)
INSPECT_VALUE_CHARS = 80
# 社長の略歴だけは長めに出す
INSPECT_PRESIDENT_CAREER_CHARS = 1500

# (集計の表示名, Profile の属性名)
FIELDS: tuple[tuple[str, str], ...] = (
    ("上場日", "listed_on"),
    ("社長", "president_name"),
    ("創業社長の判定", "founder_active"),
    ("平均年齢", "average_age"),
)


def _order_key(d: dict[str, Any]) -> tuple[str, str]:
    return (d.get("submitted_at") or "", d["doc_id"])


def pending_documents(supabase: Any, limit: int) -> list[dict[str, Any]]:
    """company_profiles にまだ doc_id が無い有報を、提出の新しい順に最大 limit 件返す。

    同じ (code, period_end) で提出の新しい書類がすでに保存されているときは、
    古い書類を対象にしない（読み直しを防ぐ）。
    """
    saved = _pages(supabase.table("company_profiles").select("doc_id,code,period_end,submitted_at"))
    done = {r["doc_id"] for r in saved}
    latest_saved: dict[tuple[Any, Any], str] = {}
    for r in saved:
        key = (r["code"], r["period_end"])
        if (r.get("submitted_at") or "") > latest_saved.get(key, ""):
            latest_saved[key] = r.get("submitted_at") or ""
    docs = _pages(
        supabase.table("edinet_documents")
        .select("doc_id,code,period_end,submitted_at")
        .in_("doc_type_code", DOC_TYPES)
        .eq("csv_flag", True)
        .order("submitted_at")
        .order("doc_id")
    )
    pending = [
        d
        for d in docs
        if d.get("code")
        and d.get("submitted_at")
        and d["doc_id"] not in done
        and d["submitted_at"] > latest_saved.get((d["code"], d.get("period_end")), "")
    ]
    pending.sort(key=_order_key, reverse=True)
    return pending[:limit]


def save_document(client: EdinetClient, supabase: Any, doc: dict[str, Any]) -> Profile:
    """1 件の書類を読み、company_profiles に upsert する。取り出した結果を返す。

    期末日がどこにも無いときは PeriodEndMissingError（保存しない）。
    保存済みの行のほうが提出が新しいときは、上書きしない。
    """
    csv_rows = read_csv_zip(client.download_csv(doc["doc_id"]))
    period_end = resolve_period_end(doc, csv_rows)
    profile = parse_profile(csv_rows)
    existing = (
        supabase.table("company_profiles")
        .select("submitted_at")
        .eq("code", doc["code"])
        .eq("period_end", period_end)
        .execute()
        .data
        or []
    )
    if any((r.get("submitted_at") or "") > doc["submitted_at"] for r in existing):
        return profile
    row = {
        "code": doc["code"],
        "period_end": period_end,
        "doc_id": doc["doc_id"],
        "submitted_at": doc["submitted_at"],
        "listed_on": profile.listed_on.isoformat() if profile.listed_on else None,
        "president_name": profile.president_name,
        "founder_active": profile.founder_active,
        "founder_evidence": profile.founder_evidence,
        "average_age": profile.average_age,
    }
    supabase.table("company_profiles").upsert(row, on_conflict="code,period_end").execute()
    return profile


def ingest(
    client: EdinetClient, supabase: Any, limit: int
) -> tuple[list[str], int, dict[str, int]]:
    """未処理の書類を順に保存する。(失敗した doc_id、処理件数、項目ごとの取れた件数) を返す。"""
    failed: list[str] = []
    processed = 0
    counts = {label: 0 for label, _ in FIELDS}
    for doc in pending_documents(supabase, limit):
        try:
            profile = save_document(client, supabase, doc)
        except PeriodEndMissingError:
            print(f"{doc['doc_id']}: {NO_PERIOD_END_MESSAGE}")
            continue
        except Exception as e:  # noqa: BLE001 - 1 件の失敗で全体を止めず、doc_id を残す
            print(
                f"{doc['doc_id']}: 失敗しました（{type(e).__name__}: {str(e)[:MAX_ERROR_CHARS]}）"
            )
            failed.append(doc["doc_id"])
            continue
        processed += 1
        for label, attr in FIELDS:
            if getattr(profile, attr) is not None:
                counts[label] += 1
        print(f"{doc['doc_id']}: 処理しました")
    return failed, processed, counts


def inspect(client: EdinetClient, doc_id: str) -> None:
    """保存せずに、要素 ID と値の先頭、取り出した結果を出す（要素 ID の確認用）。"""
    rows = read_csv_zip(client.download_csv(doc_id))
    president = president_contexts(rows)
    for row in rows:
        if any(k in row["element_id"] for k in INSPECT_KEYWORDS):
            is_career = row["element_id"] == OFFICER_CAREER and row["context_id"] in president
            limit = INSPECT_PRESIDENT_CAREER_CHARS if is_career else INSPECT_VALUE_CHARS
            value = row["value"].replace("\n", " ")[:limit]
            print(f"{row['element_id']}\t{row['context_id']}\t{value}")
    print(parse_profile(rows))


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="有報から会社の属性を取り込む")
    parser.add_argument("--limit", type=int, default=200, help="1 回に処理する書類の最大件数")
    parser.add_argument("--inspect", metavar="DOC_ID", help="保存せずに 1 件の中身を確かめる")
    args = parser.parse_args(argv)
    if args.limit < 1:
        parser.error("--limit は 1 以上にしてください")

    client = EdinetClient(EdinetConfig.from_env())
    if args.inspect:
        inspect(client, args.inspect)
        return

    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    failed, processed, counts = ingest(client, supabase, args.limit)
    print(f"処理した件数: {processed}")
    for label, n in counts.items():
        print(f"{label} {n}/{processed}")
    if failed:
        print("失敗した doc_id: " + ", ".join(failed))
        sys.exit(1)


if __name__ == "__main__":
    main()
