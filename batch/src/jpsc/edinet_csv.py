"""EDINET の CSV（XBRL_TO_CSV）の ZIP を読む。"""

from __future__ import annotations

import csv
import io
import zipfile

COLUMNS = (
    "element_id",
    "name",
    "context_id",
    "relative_year",
    "consolidated",
    "period",
    "unit_id",
    "unit",
    "value",
)
# 本文の CSV のファイル名の先頭（監査報告書の jpaud などは読まない）
BODY_PREFIXES = ("jpcrp", "jplvh")
FOLDER = "XBRL_TO_CSV/"


def read_csv_zip(data: bytes) -> list[dict[str, str]]:
    """ZIP の本文の CSV（UTF-16、タブ区切り）を、1 行 1 辞書で返す。"""
    rows: list[dict[str, str]] = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for name in sorted(z.namelist()):
            if not name.startswith(FOLDER) or not name.endswith(".csv"):
                continue
            if not name[len(FOLDER) :].startswith(BODY_PREFIXES):
                continue
            text = z.read(name).decode("utf-16")
            reader = csv.reader(io.StringIO(text), delimiter="\t", quotechar='"')
            next(reader, None)  # 見出し行
            for cols in reader:
                if not cols:
                    continue
                cols = cols[: len(COLUMNS)] + [""] * (len(COLUMNS) - len(cols))
                rows.append(dict(zip(COLUMNS, cols, strict=True)))
    return rows


def find_value(
    rows: list[dict[str, str]],
    element_id: str,
    *,
    relative_year: str | None = None,
    consolidated: str | None = None,
) -> str | None:
    """要素 ID と条件に合う最初の行の値を返す。無ければ None。"""
    for row in rows:
        if row["element_id"] != element_id:
            continue
        if relative_year is not None and row["relative_year"] != relative_year:
            continue
        if consolidated is not None and row["consolidated"] != consolidated:
            continue
        return row["value"]
    return None
