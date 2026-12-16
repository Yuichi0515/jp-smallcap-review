"""大量保有報告書の CSV から値を取り出し、提出者をアクティビスト一覧と照合する（純粋な関数）。

要素 ID は実データで違っていたら直す前提で、定数にまとめている。
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

# 当該報告の保有割合、前回の報告の保有割合、保有目的
RATIO = "jplvh_cor:HoldingRatioOfShareCertificatesEtc"
RATIO_PREV = "jplvh_cor:HoldingRatioOfShareCertificatesEtcPerLastReport"
PURPOSE = "jplvh_cor:PurposeOfHolding"

# 共同保有者ごとの行は、コンテキスト ID に Member が付く。合計の行は付かない。
_MEMBER_MARK = "Member"

# 照合の前に除く会社の種類の表記（NFKC と小文字にそろえたあとの形）
_COMPANY_WORDS = (
    "株式会社",
    "(株)",
    "合同会社",
    "有限会社",
    "(同)",
    "(有)",
    "co.,ltd.",
    "co.,ltd",
    "company",
    "limited",
    "ltd.",
    "ltd",
    "llc",
    "inc.",
    "inc",
    "corporation",
    "corp.",
    "corp",
)
_SPACES = re.compile(r"[\s　]+")


@dataclass(frozen=True)
class Activist:
    """activists の 1 行分。"""

    id: int
    name: str
    aliases: tuple[str, ...] = ()


@dataclass(frozen=True)
class ActivistMatch:
    is_activist: bool
    activist_id: int | None


@dataclass(frozen=True)
class LargeHoldingValues:
    ratio: float | None
    ratio_prev: float | None
    purpose: str | None


def normalize_filer(name: str) -> str:
    """照合用に、全角・半角と大文字・小文字をそろえ、空白と会社の種類の表記を除く。"""
    text = unicodedata.normalize("NFKC", name).lower()
    text = _SPACES.sub("", text)
    for word in _COMPANY_WORDS:
        text = text.replace(word, "")
    return text


def match_activist(filer_name: str, activists: list[Activist]) -> ActivistMatch:
    """提出者名と、アクティビストの名前・別名のどちらかが、もう一方に含まれるとき、その id を返す。"""
    filer = normalize_filer(filer_name)
    if filer:
        for activist in activists:
            for candidate in (activist.name, *activist.aliases):
                key = normalize_filer(candidate)
                if key and (key in filer or filer in key):
                    return ActivistMatch(True, activist.id)
    return ActivistMatch(False, None)


def _to_ratio(text: str | None) -> float | None:
    """割合を 1 を 100% とする小数にする。「7.12%」や 7.12 は 0.0712 に直す。"""
    if text is None:
        return None
    stripped = unicodedata.normalize("NFKC", text).strip()
    percent = stripped.endswith("%")
    try:
        value = float(stripped.rstrip("%").replace(",", "").strip())
    except ValueError:
        return None
    if percent or value > 1:
        value /= 100
    return round(value, 10)


def _pick(rows: list[dict[str, str]], element_id: str) -> str | None:
    """要素の値を返す。共同保有者ごとの行より、合計の行を優先する。"""
    candidates = [r for r in rows if r["element_id"] == element_id and r["value"].strip()]
    for r in candidates:
        if _MEMBER_MARK not in r["context_id"]:
            return r["value"].strip()
    return candidates[0]["value"].strip() if candidates else None


def parse_large_holding(rows: list[dict[str, str]]) -> LargeHoldingValues:
    """read_csv_zip の結果から、保有割合・前回の割合・保有目的を取り出す。"""
    return LargeHoldingValues(
        ratio=_to_ratio(_pick(rows, RATIO)),
        ratio_prev=_to_ratio(_pick(rows, RATIO_PREV)),
        purpose=_pick(rows, PURPOSE),
    )
