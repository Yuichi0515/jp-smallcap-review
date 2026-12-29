"""「最新の開示」と「現金の決算」の選び方（定義は batch/tests/expected/README.md）。

日次の計算（compute）、過去分の計算（metrics_backfill）、EDINET の指標（edinet_daily）が
同じこの関数を使う。DB には触らない純粋な関数。
"""

from __future__ import annotations

import datetime as dt
from collections.abc import Mapping, Sequence
from typing import Any

CASH_MAX_AGE_DAYS = 250  # 現金の決算の期末日がこれより前（251 日以上）なら古すぎる
FY_COUNT = 2  # 直近通期と前期
_BALANCE_KEYS = ("cash_eq", "total_assets", "equity")


def _has_balance_sheet(row: Mapping[str, Any]) -> bool:
    return row.get("total_assets") is not None


def _order(row: Mapping[str, Any]) -> tuple[str, str]:
    return (str(row["disclosed_date"]), str(row.get("period_end") or ""))


def _to_date(value: Any) -> dt.date:
    return value if isinstance(value, dt.date) else dt.date.fromisoformat(str(value)[:10])


def _is_valid_revision(rev: Mapping[str, Any], base: Mapping[str, Any]) -> bool:
    """予想の修正を使えるか。決算より後の開示で、期（fiscal_year_end）が決算以降のものだけ。

    period_end では判定しない。決算と同じ日の修正と、前の期の修正は使わない。
    """
    if str(rev["disclosed_date"]) <= str(base["disclosed_date"]):
        return False
    rev_fye, base_fye = rev.get("fiscal_year_end"), base.get("fiscal_year_end")
    if rev_fye is None or base_fye is None:
        return False
    return str(rev_fye)[:10] >= str(base_fye)[:10]


def resolve_latest(
    rows: Sequence[Mapping[str, Any]], metric_date: str
) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """metric_date までに開示された決算から、最新の開示と直近通期・前期（新しい順）を選ぶ。

    最新の開示は、総資産のあるいちばん新しい決算に、後から出た予想の修正を重ねたもの。
    ネットキャッシュの 3 つの数字（cash_eq、total_assets、equity）は「現金の決算」から取り、
    使った決算の期末日を net_cash_as_of に入れる。作れないときは 4 つとも None。
    最新の開示が無いときは (None, [])。
    """
    visible = [r for r in rows if str(r["disclosed_date"]) <= metric_date]
    statements = sorted((r for r in visible if _has_balance_sheet(r)), key=_order)
    if not statements:
        return None, []
    base = statements[-1]
    latest = dict(base)

    revisions = sorted(
        (r for r in visible if not _has_balance_sheet(r) and _is_valid_revision(r, base)),
        key=_order,
    )
    for rev in revisions:
        for key, value in rev.items():
            if key.startswith("forecast_") and value is not None:
                latest[key] = value

    latest.update({k: None for k in _BALANCE_KEYS})
    latest["net_cash_as_of"] = None
    cash_rows = [r for r in statements if all(r.get(k) is not None for k in _BALANCE_KEYS)]
    if cash_rows:
        cash = cash_rows[-1]
        age = (_to_date(metric_date) - _to_date(cash["period_end"])).days
        if age <= CASH_MAX_AGE_DAYS:
            latest.update({k: cash[k] for k in _BALANCE_KEYS})
            latest["net_cash_as_of"] = str(cash["period_end"])[:10]

    fy = [r for r in statements if r.get("period_type") == "FY"][-FY_COUNT:]
    fy.reverse()
    return latest, [dict(r) for r in fy]
