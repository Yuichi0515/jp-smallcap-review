"""有価証券報告書の CSV から、会社の属性（上場日、創業社長、平均年齢）を取り出す（純粋な関数）。

要素 ID は、どれも実データでは未確認の候補である。違っていたら、下の定数だけを直せばよい。
DB と通信には触らない。取れない項目は None にし、例外にしない。
"""

from __future__ import annotations

import contextlib
import html
import re
import unicodedata
from dataclasses import dataclass
from datetime import date

from jpsc.edinet_holders import (
    OFFICER_NAME,
    OFFICER_NAME_PROPOSAL,
    OFFICER_TITLE,
    OFFICER_TITLE_PROPOSAL,
)

# 実データでは未確認。違っていたらここだけを直す。
AVERAGE_AGE = (
    "jpcrp_cor:AverageAgeYearsInformationAboutReportingCompanyInformationAboutEmployees"  # 平均年齢
)
COMPANY_HISTORY = "jpcrp_cor:CompanyHistoryTextBlock"  # 沿革
OFFICER_CAREER = (
    "jpcrp_cor:CareerSummaryInformationAboutDirectorsAndCorporateAuditorsTextBlock"  # 役員の略歴
)

AGE_MIN = 18
AGE_MAX = 80

_ERA_BASE = {"令和": 2018, "平成": 1988, "昭和": 1925}
_DATE = re.compile(r"(令和|平成|昭和)?\s*(\d+|元)\s*年\s*(\d+)\s*月(?:\s*(\d+)\s*日)?")
# 上場と数えない言葉（市場の移行、子会社の上場、廃止など）
_NOT_LISTING = re.compile(r"移行|市場変更|変更|子会社|関連会社|廃止|予定")
_PRESIDENT_TITLE = re.compile(r"社長|CEO|最高経営責任者")
# 「当社設立」「当社を創業」「当社（現 ○○）設立」。「当社の関連会社」「当社子会社」は含めない
_FOUNDED = re.compile(
    r"当社\s*(?:\([^)]*\)\s*)?を?\s*(?:設立|創業)"
    # 社名を変えた会社の「株式会社○○（現当社）設立」「○○（現・当社）創業」
    r"|\(\s*現[\s:・]*当社\s*\)\s*を?\s*(?:設立|創業)"
)
# 社長の肩書きが誰にも無いときの代わりに、代表権のある役職を探す
_REPRESENTATIVE_TITLE = re.compile(r"代表取締役|代表執行役")
_NOT_PRESIDENT_TITLE = re.compile(r"会長|副社長|専務|常務")
# 略歴を 1 つの経歴ごとに分ける区切り（句点、改行、年月の手前）
_CAREER_SPLIT = re.compile(r"[。\n]|(?=\d{4}年\s*\d{1,2}月)")
_BREAKS = re.compile(r"(?i)<\s*(?:br|/p|/tr|/td|/th|/div|/li)[^>]*>")
_TAGS = re.compile(r"<[^>]+>")


@dataclass(frozen=True)
class Profile:
    """company_profiles の 1 社分（code などは取り込み側で付ける）。"""

    listed_on: date | None
    president_name: str | None
    founder_active: bool | None
    founder_evidence: str | None
    average_age: float | None


def _text(value: str) -> str:
    """HTML のタグを除き、全角数字などを半角にして、行ごとの文字列にする。"""
    text = _BREAKS.sub("\n", value)
    text = html.unescape(_TAGS.sub("", text))
    text = unicodedata.normalize("NFKC", text)
    lines = (re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines())
    return "\n".join(line for line in lines if line)


def _first_text(rows: list[dict[str, str]], element_id: str) -> str | None:
    for row in rows:
        if row["element_id"] == element_id and row["value"].strip():
            return row["value"]
    return None


def _parse_date(m: re.Match[str]) -> date | None:
    era, year_text, month_text, day_text = m.groups()
    year = 1 if year_text == "元" else int(year_text)
    if era:
        year += _ERA_BASE[era]
    try:
        return date(year, int(month_text), int(day_text) if day_text else 1)
    except ValueError:
        return None


def _parse_listed_on(rows: list[dict[str, str]]) -> date | None:
    """沿革の、いちばん古い上場の日。移行や子会社の上場は数えない。"""
    raw = _first_text(rows, COMPANY_HISTORY)
    if raw is None:
        return None
    text = _text(raw)
    matches = list(_DATE.finditer(text))
    found: list[date] = []
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        entry = text[m.end() : end]
        if "上場" not in entry or _NOT_LISTING.search(entry):
            continue
        d = _parse_date(m)
        if d is not None:
            found.append(d)
    return min(found) if found else None


def _parse_average_age(rows: list[dict[str, str]]) -> float | None:
    for row in rows:
        if row["element_id"] != AVERAGE_AGE or not row["value"].strip():
            continue
        m = re.search(r"\d+(?:\.\d+)?", unicodedata.normalize("NFKC", row["value"]))
        if m is None:
            continue
        age = float(m.group())
        return age if AGE_MIN <= age <= AGE_MAX else None
    return None


def _officers(rows: list[dict[str, str]]) -> list[tuple[str, str, str]]:
    """(コンテキスト ID, 名前, 役職) の一覧。通常の要素を先に、Proposal を後に読む。"""
    result: list[tuple[str, str, str]] = []
    for name_id, title_id in (
        (OFFICER_NAME, OFFICER_TITLE),
        (OFFICER_NAME_PROPOSAL, OFFICER_TITLE_PROPOSAL),
    ):
        names: dict[str, str] = {}
        titles: dict[str, str] = {}
        for row in rows:
            value = row["value"].strip()
            if not value:
                continue
            if row["element_id"] == name_id:
                names.setdefault(row["context_id"], value)
            elif row["element_id"] == title_id:
                titles.setdefault(row["context_id"], value)
        for context_id, name in names.items():
            if context_id in titles:
                result.append((context_id, name, titles[context_id]))
    return result


def _is_president(title: str) -> bool:
    t = unicodedata.normalize("NFKC", title).replace("副社長", "")
    return _PRESIDENT_TITLE.search(t) is not None


def _find_president(officers: list[tuple[str, str, str]]) -> tuple[str, str] | None:
    """(コンテキスト ID, 名前)。社長の肩書きが誰にも無いときだけ、代表取締役が 1 人ならその人。"""
    president = next(((c, n) for c, n, t in officers if _is_president(t)), None)
    if president is not None:
        return president
    candidates: dict[str, str] = {}
    for c, n, t in officers:
        t = unicodedata.normalize("NFKC", t)
        if _REPRESENTATIVE_TITLE.search(t) and not _NOT_PRESIDENT_TITLE.search(t):
            candidates.setdefault(n, c)
    if len(candidates) != 1:
        return None
    name, context_id = next(iter(candidates.items()))
    return context_id, name


def _name_pattern(name: str) -> re.Pattern[str]:
    chars = re.sub(r"\s", "", unicodedata.normalize("NFKC", name))
    return re.compile(r"\s*".join(re.escape(c) for c in chars))


def _career_of(text: str, name: str, others: list[str]) -> str | None:
    """略歴の本文から、名前で始まる部分（次の役員の名前まで）を切り出す。"""
    m = _name_pattern(name).search(text)
    if m is None:
        return None
    end = len(text)
    for other in others:
        o = _name_pattern(other).search(text, m.end())
        if o is not None:
            end = min(end, o.start())
    return text[m.start() : end]


def _founder(rows: list[dict[str, str]]) -> tuple[str | None, bool | None, str | None]:
    """(社長の名前, 創業社長か, その根拠の一文)。"""
    officers = _officers(rows)
    president = _find_president(officers)
    if president is None:
        return None, None, None
    context_id, name = president
    career: str | None = None
    # 役員ごとに略歴が分かれていれば、それを使う
    for row in rows:
        if (
            row["element_id"] == OFFICER_CAREER
            and row["context_id"] == context_id
            and row["value"].strip()
        ):
            career = _text(row["value"])
            break
    if career is None:
        block = _first_text(rows, OFFICER_CAREER)
        if block is not None:
            others = [n for _, n, _ in officers if n != name]
            career = _career_of(_text(block), name, others)
    if not career:
        return name, None, None
    for entry in _CAREER_SPLIT.split(career):
        if _FOUNDED.search(entry):
            return name, True, entry.strip()
    return name, False, None


def president_contexts(rows: list[dict[str, str]]) -> set[str]:
    """社長と判定した役員のコンテキスト ID（--inspect 用）。"""
    officers = _officers(rows)
    found = _find_president(officers)
    return {c for c, n, _ in officers if n == found[1]} if found else set()


def parse_profile(rows: list[dict[str, str]]) -> Profile:
    """read_csv_zip の結果から、会社の属性を取り出す。取れない項目は None。"""
    listed_on = average_age = None
    president = founder_active = founder_evidence = None
    # 取れない項目は None にする（例外にしない）
    with contextlib.suppress(Exception):
        listed_on = _parse_listed_on(rows)
    with contextlib.suppress(Exception):
        average_age = _parse_average_age(rows)
    with contextlib.suppress(Exception):
        president, founder_active, founder_evidence = _founder(rows)
    return Profile(listed_on, president, founder_active, founder_evidence, average_age)
