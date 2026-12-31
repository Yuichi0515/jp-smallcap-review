"""株式分割・併合の前後で、株数、1 株あたりの配当、株価、出来高の基準をそろえる。

定義は batch/tests/expected/README.md の「株式分割と併合」のとおり。
係数（stock_splits.factor）は J-Quants の AdjFactor で、1:2 の分割なら 0.5。
load_splits 以外は DB に触らない純粋な関数。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

PAGE_SIZE = 1000
_SHARE_KEYS = ("shares_outstanding", "treasury_shares")
_PER_SHARE_KEYS = ("dividend_annual", "forecast_dividend_annual")


def load_splits(
    supabase: Any, code: str | None = None, page_size: int = PAGE_SIZE
) -> dict[str, list[dict[str, Any]]]:
    """分割・併合の記録を銘柄ごとに読む。code を省略すると全銘柄（年に数百行）。"""
    out: dict[str, list[dict[str, Any]]] = {}
    start = 0
    while True:
        query = supabase.table("stock_splits").select("code,ex_date,factor")
        if code is not None:
            query = query.eq("code", code)
        query = query.order("code").order("ex_date").range(start, start + page_size - 1)
        data = query.execute().data or []
        for r in data:
            out.setdefault(r["code"], []).append(r)
        if len(data) < page_size:
            return out
        start += page_size


def split_factor(splits: Sequence[Mapping[str, Any]], after: str, until: str) -> float:
    """after より後、until 以前に権利落ちした分割・併合の係数の積。無ければ 1。"""
    factor = 1.0
    for s in splits:
        if after < str(s["ex_date"]) <= until:
            factor *= float(s["factor"])
    return factor


def _scale(row: dict[str, Any], keys: Sequence[str], ratio: float) -> None:
    for key in keys:
        if row.get(key) is not None:
            row[key] = float(row[key]) * ratio


def adjust_prices(
    prices: Sequence[Mapping[str, Any]], splits: Sequence[Mapping[str, Any]], metric_date: str
) -> list[dict[str, Any]]:
    """日足の終値と出来高を metric_date の基準に直す。売買代金は分割で変わらないのでそのまま。"""
    out = []
    for p in prices:
        row = dict(p)
        factor = split_factor(splits, str(row["trade_date"]), metric_date) if splits else 1.0
        if factor != 1.0:
            _scale(row, ("close",), factor)
            _scale(row, ("volume",), 1 / factor)
        out.append(row)
    return out


def adjust_disclosures(
    rows: Sequence[Mapping[str, Any]], splits: Sequence[Mapping[str, Any]], metric_date: str
) -> list[dict[str, Any]]:
    """決算の株数と 1 株あたりの配当を metric_date の基準に直す。

    開示日より後に権利落ちした分だけ直す（期末日と開示日の間の分割は、決算の株数に反映済みのため）。
    """
    out = []
    for r in rows:
        row = dict(r)
        factor = split_factor(splits, str(row["disclosed_date"]), metric_date) if splits else 1.0
        if factor != 1.0:
            _scale(row, _SHARE_KEYS, 1 / factor)
            _scale(row, _PER_SHARE_KEYS, factor)
        out.append(row)
    return out
