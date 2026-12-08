"""20 日平均売買代金と市場の体温の計算。

定義は batch/tests/expected/README.md の「市場の体温と売買代金」。
日足は古い順に並べ、最後が当日。取引の無い日（None）は除いて計算する。
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

DEFAULT_MA_GAP_THRESHOLD = 0.25
DEFAULT_VOLUME_SURGE_RATIO = 3.0
DEFAULT_LOW_POSITION = 0.2
DEFAULT_LOW_VOLUME_RATIO = 0.7

HOT = "過熱"
NEGLECTED = "放置"
NORMAL = "平常"

_MA_DAYS = 25
_VOLUME_LONG_DAYS = 20
_VOLUME_SHORT_DAYS = 5
_RANGE_DAYS = 250
_TURNOVER_DAYS = 20


@dataclass(frozen=True)
class Temperature:
    """市場の体温の計算結果。計算できない項目は None。"""

    ma_gap_25d: float | None
    volume_ratio: float | None
    position_52w: float | None
    temperature: str | None


def _valid(values: Sequence[float | None]) -> list[float]:
    return [v for v in values if v is not None]


def avg_turnover_20d(turnovers: Sequence[float | None]) -> float | None:
    """直近 20 営業日の売買代金の平均。20 日分に満たなければ None。"""
    vals = _valid(turnovers)
    if len(vals) < _TURNOVER_DAYS:
        return None
    recent = vals[-_TURNOVER_DAYS:]
    return sum(recent) / _TURNOVER_DAYS


def calc_temperature(
    closes: Sequence[float | None],
    volumes: Sequence[float | None],
    *,
    ma_gap_threshold: float = DEFAULT_MA_GAP_THRESHOLD,
    volume_surge_ratio: float = DEFAULT_VOLUME_SURGE_RATIO,
    low_position: float = DEFAULT_LOW_POSITION,
    low_volume_ratio: float = DEFAULT_LOW_VOLUME_RATIO,
) -> Temperature:
    """25 日線からの乖離、出来高の比率、52 週レンジ内の位置、体温を計算する。"""
    cs = _valid(closes)
    vs = _valid(volumes)
    if len(cs) < _MA_DAYS or len(vs) < _VOLUME_LONG_DAYS:
        return Temperature(None, None, None, None)

    ma = sum(cs[-_MA_DAYS:]) / _MA_DAYS
    ma_gap = cs[-1] / ma - 1 if ma > 0 else None

    long_avg = sum(vs[-_VOLUME_LONG_DAYS:]) / _VOLUME_LONG_DAYS
    short_avg = sum(vs[-_VOLUME_SHORT_DAYS:]) / _VOLUME_SHORT_DAYS
    volume_ratio = short_avg / long_avg if long_avg > 0 else None

    window = cs[-_RANGE_DAYS:]
    high, low = max(window), min(window)
    position = (cs[-1] - low) / (high - low) if high != low else None

    hot = (ma_gap is not None and ma_gap >= ma_gap_threshold) or (
        volume_ratio is not None and volume_ratio >= volume_surge_ratio
    )
    if hot:
        temp = HOT
    elif (
        position is not None
        and volume_ratio is not None
        and position <= low_position
        and volume_ratio <= low_volume_ratio
    ):
        temp = NEGLECTED
    else:
        temp = NORMAL
    return Temperature(ma_gap, volume_ratio, position, temp)
