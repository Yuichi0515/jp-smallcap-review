"""短期見通し（想定レンジ）の計算と答え合わせ。

定義は batch/tests/expected/README.md の「短期見通しの想定レンジ」。
DB に触らない純粋な関数。
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from itertools import pairwise

# 幅の係数 k（±1σ）。
DEFAULT_K = 1.0
# 見通しの期間（営業日）。キーは保存や集計で使うラベル。
HORIZONS: dict[str, int] = {"1d": 1, "5d": 5, "20d": 20}
# σ の計算に使う終値の本数（日次リターンは 60 個）。
REQUIRED_CLOSES = 61


@dataclass(frozen=True)
class Range:
    """ある期間の想定レンジ。"""

    low: float
    high: float
    due_date: date


@dataclass(frozen=True)
class Forecast:
    """σ と、期間ごとの想定レンジ。"""

    sigma: float
    ranges: dict[str, Range]


def add_business_days(base: date, days: int) -> date:
    """土日を除いて days 営業日後の日付を返す（祝日は考えない）。"""
    current = base
    remaining = days
    while remaining > 0:
        current += timedelta(days=1)
        if current.weekday() < 5:
            remaining -= 1
    return current


def _sigma(closes: Sequence[float]) -> float:
    """日次対数リターンの標本標準偏差（n - 1 で割る）。"""
    returns = [math.log(cur / prev) for prev, cur in pairwise(closes)]
    mean = sum(returns) / len(returns)
    var = sum((r - mean) ** 2 for r in returns) / (len(returns) - 1)
    return math.sqrt(var)


def forecast(base_date: date, closes: Sequence[float], k: float = DEFAULT_K) -> Forecast | None:
    """終値の並び（古い順）から想定レンジを作る。

    直近 61 日分だけを使い、61 日分に満たなければ None を返す。
    基準の終値は並びの最後の値。
    """
    if len(closes) < REQUIRED_CLOSES:
        return None
    recent = list(closes[-REQUIRED_CLOSES:])
    sigma = _sigma(recent)
    base = recent[-1]
    ranges = {}
    for label, h in HORIZONS.items():
        width = k * sigma * math.sqrt(h)
        ranges[label] = Range(
            low=base * math.exp(-width),
            high=base * math.exp(width),
            due_date=add_business_days(base_date, h),
        )
    return Forecast(sigma=sigma, ranges=ranges)


def answer(base_close: float, low: float, high: float, actual_close: float) -> tuple[str, float]:
    """答え合わせ。(判定, リターン) を返す。下限・上限ちょうどは hit。"""
    verdict = "hit" if low <= actual_close <= high else "miss"
    return verdict, actual_close / base_close - 1
