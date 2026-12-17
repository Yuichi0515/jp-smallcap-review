"""書類の期末日を決める。訂正報告書では書類一覧の periodEnd が空のことがあるため、CSV から補う。"""

from __future__ import annotations

import datetime as dt
from typing import Any

from jpsc.edinet_csv import find_value

# 当会計期間終了日（CSV の値は 2026-03-31 の形）
PERIOD_END_ELEMENT = "jpdei_cor:CurrentPeriodEndDateDEI"
NO_PERIOD_END_MESSAGE = "期末日が無いため対象外"


class PeriodEndMissingError(Exception):
    """書類一覧にも CSV にも期末日が無い。失敗ではなく対象外として扱う。"""


def resolve_period_end(doc: dict[str, Any], rows: list[dict[str, str]]) -> str:
    """edinet_documents.period_end があればそれを、無ければ CSV の期末日を返す。

    どちらも取れないときは PeriodEndMissingError を投げる。
    """
    if doc.get("period_end"):
        return str(doc["period_end"])
    value = (find_value(rows, PERIOD_END_ELEMENT) or "").strip()
    try:
        return dt.date.fromisoformat(value).isoformat()
    except ValueError:
        raise PeriodEndMissingError(NO_PERIOD_END_MESSAGE) from None
