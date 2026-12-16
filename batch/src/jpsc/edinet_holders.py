"""有価証券報告書の CSV から、大株主と役員の持株を取り出す（純粋な関数）。

要素 ID とメンバー名は実データで違っていたら直す前提で、定数にまとめている。
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# 大株主の状況
HOLDER_NAME = "jpcrp_cor:NameMajorShareholders"
HOLDER_SHARES = "jpcrp_cor:NumberOfSharesHeld"
HOLDER_RATIO = "jpcrp_cor:ShareholdingRatio"
# 順位のメンバー（コンテキスト ID に含まれる）。例: No1MajorShareholdersMember
HOLDER_RANK_PATTERN = re.compile(r"No(\d+)MajorShareholdersMember")

# 役員の状況
OFFICER_NAME = "jpcrp_cor:NameInformationAboutDirectorsAndCorporateAuditors"
OFFICER_TITLE = "jpcrp_cor:TitleInformationAboutDirectorsAndCorporateAuditors"
OFFICER_SHARES = "jpcrp_cor:NumberOfSharesHeldOwnedByDirectorsAndCorporateAuditors"

_SPACES = re.compile(r"[\s　]+")


@dataclass(frozen=True)
class HolderRow:
    """shareholders の 1 行分（code、as_of、doc_id は取り込み側で付ける）。"""

    rank: int | None
    holder_name: str
    shares: float | None
    ratio: float | None
    is_officer: bool
    officer_title: str | None


def normalize_name(name: str) -> str:
    """全角・半角の空白をすべて除く（名前の照合用）。"""
    return _SPACES.sub("", name)


def _to_number(text: str | None) -> float | None:
    if text is None:
        return None
    cleaned = text.replace(",", "").replace("，", "").strip()
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def _to_ratio(text: str | None) -> float | None:
    """割合を 1 を 100% とする小数にする。「25.3%」や 25.3 は 0.253 に直す。"""
    if text is None:
        return None
    stripped = text.strip()
    percent = stripped.endswith(("%", "％"))
    value = _to_number(stripped.rstrip("%％"))
    if value is None:
        return None
    if percent or value > 1:
        value /= 100
    return round(value, 10)


def _group(rows: list[dict[str, str]], elements: dict[str, str]) -> dict[str, dict[str, str]]:
    """コンテキスト ID ごとに、{項目: 値} をまとめる。値が空の行は読まない。"""
    groups: dict[str, dict[str, str]] = {}
    for row in rows:
        key = elements.get(row["element_id"])
        if key is None or not row["value"].strip():
            continue
        groups.setdefault(row["context_id"], {}).setdefault(key, row["value"].strip())
    return groups


def parse_holders(rows: list[dict[str, str]]) -> list[HolderRow]:
    """read_csv_zip の結果から、大株主と役員を組にして、名前を照合した行の一覧を返す。

    大株主は順位の昇順。大株主と名前が一致した役員は、その行に is_officer と役職名を入れる。
    大株主に入っていない役員は、株式数が正のときだけ rank なし・割合なしの行にする。
    """
    holder_groups = _group(
        rows, {HOLDER_NAME: "name", HOLDER_SHARES: "shares", HOLDER_RATIO: "ratio"}
    )
    officer_groups = _group(
        rows, {OFFICER_NAME: "name", OFFICER_TITLE: "title", OFFICER_SHARES: "shares"}
    )

    officers: dict[str, tuple[str, str | None, float | None]] = {}
    for g in officer_groups.values():
        if "name" not in g:
            continue
        officers.setdefault(
            normalize_name(g["name"]), (g["name"], g.get("title"), _to_number(g.get("shares")))
        )

    holders: list[tuple[int, dict[str, str]]] = []
    for context_id, g in holder_groups.items():
        m = HOLDER_RANK_PATTERN.search(context_id)
        if m and "name" in g:
            holders.append((int(m.group(1)), g))
    holders.sort(key=lambda x: x[0])

    result: list[HolderRow] = []
    matched: set[str] = set()
    seen_names: set[str] = set()
    for rank, g in holders:
        key = normalize_name(g["name"])
        if key in seen_names:
            continue
        seen_names.add(key)
        officer = officers.get(key)
        if officer:
            matched.add(key)
        result.append(
            HolderRow(
                rank=rank,
                holder_name=g["name"],
                shares=_to_number(g.get("shares")),
                ratio=_to_ratio(g.get("ratio")),
                is_officer=officer is not None,
                officer_title=officer[1] if officer else None,
            )
        )

    for key, (name, title, shares) in officers.items():
        if key in matched or key in seen_names:
            continue
        if not shares or shares <= 0:
            continue
        result.append(HolderRow(None, name, shares, None, True, title))
    return result
