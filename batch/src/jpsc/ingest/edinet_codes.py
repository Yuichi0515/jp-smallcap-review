"""EDINET コードリストから edinet_codes（EDINET コード → 銘柄コード）を作り直す。"""

from __future__ import annotations

import csv
import datetime as dt
import io
import zipfile
from typing import Any

import httpx

from jpsc.config import Config
from jpsc.ingest.edinet_docs import CHUNK_SIZE, MAX_ERROR_CHARS

CODELIST_URL = "https://disclosure2dl.edinet-fsa.go.jp/searchdocument/codelist/Edinetcode.zip"
CSV_NAME = "EdinetcodeDlInfo.csv"
EDINET_COL = "ＥＤＩＮＥＴコード"
SEC_COL = "証券コード"


def fetch_zip(http: httpx.Client | None = None) -> bytes:
    """コードリストの ZIP を 1 回だけ取得する。"""
    client = http or httpx.Client(timeout=60, follow_redirects=True)
    resp = client.get(CODELIST_URL)
    if resp.status_code != 200:
        raise RuntimeError(
            f"EDINET コードリストの取得に失敗しました: HTTP {resp.status_code} {resp.text[:MAX_ERROR_CHARS]}"
        )
    return resp.content


def parse_codelist(zip_bytes: bytes) -> list[dict[str, str]]:
    """ZIP 内の CSV を読み、証券コードがある行だけ edinet_code と code にして返す。"""
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        names = [n for n in zf.namelist() if n.endswith(CSV_NAME)]
        if not names:
            raise RuntimeError(f"ZIP に {CSV_NAME} がありません: {zf.namelist()}")
        text = zf.read(names[0]).decode("cp932")
    lines = io.StringIO(text)
    next(lines, None)  # 1 行目は説明の行
    reader = csv.DictReader(lines)
    fields = reader.fieldnames or []
    if EDINET_COL not in fields or SEC_COL not in fields:
        raise RuntimeError(f"列が見つかりません。見つかった列名: {fields}")
    rows: dict[str, dict[str, str]] = {}
    for r in reader:
        edinet_code = (r.get(EDINET_COL) or "").strip()
        code = (r.get(SEC_COL) or "").strip()
        if edinet_code and code:
            rows[edinet_code] = {"edinet_code": edinet_code, "code": code}
    return list(rows.values())


def upsert_codes(supabase: Any, rows: list[dict[str, str]]) -> int:
    now = dt.datetime.now(dt.UTC).isoformat()
    full = [{**r, "updated_at": now} for r in rows]
    for i in range(0, len(full), CHUNK_SIZE):
        supabase.table("edinet_codes").upsert(
            full[i : i + CHUNK_SIZE], on_conflict="edinet_code"
        ).execute()
    return len(full)


def main() -> None:
    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    n = upsert_codes(supabase, parse_codelist(fetch_zip()))
    print(f"{n} 件の EDINET コードを取り込みました")


if __name__ == "__main__":
    main()
