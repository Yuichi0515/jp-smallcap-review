"""過去検証の計算。DB に触らない純粋な関数。

過去の各営業日に条件を当てたときの候補の、その後 5・10・20 営業日の成績を TOPIX と比べる。
"""

from __future__ import annotations

from collections.abc import Collection, Mapping, Sequence
from typing import Any

from jpsc.screening.merged import screen_merged
from jpsc.screening.rules import screen

HORIZONS = (5, 10, 20)
MAX_DRAWDOWN_DAYS = 20
STRATEGIES = ("kiyohara", "endo", "merged")

Day = tuple[Any, Sequence[Mapping[str, Any]]]


def _mean(values: Sequence[float]) -> float | None:
    return sum(values) / len(values) if values else None


def _max_drawdown(
    series: Mapping[Any, float], dates: Sequence[Any], i: int, base: float
) -> float | None:
    """候補日の翌営業日から 20 営業日後までの最安値 ÷ 候補日の終値 − 1（0 より大きければ 0）。"""
    window = dates[i + 1 : i + 1 + MAX_DRAWDOWN_DAYS]
    lows = [series[d] for d in window if series.get(d) is not None]
    if not lows:
        return None
    return min(0.0, min(lows) / base - 1)


def _summarize(items: list[dict[str, float | None]], horizon: int) -> dict[str, Any]:
    returns = [x["ret"] for x in items if x["ret"] is not None]
    excess = [x["excess"] for x in items if x["excess"] is not None]
    excess_universe = [x["excess_universe"] for x in items if x["excess_universe"] is not None]
    drawdowns = [x["mdd"] for x in items if x["mdd"] is not None]
    return {
        "count": len(returns),
        "avg_return": _mean(returns),
        "win_rate": (sum(1 for r in returns if r > 0) / len(returns)) if returns else None,
        "avg_excess": _mean(excess),
        "avg_excess_universe": _mean(excess_universe),
        "avg_max_drawdown": _mean(drawdowns) if horizon == MAX_DRAWDOWN_DAYS else None,
        "worst_max_drawdown": min(drawdowns) if drawdowns else None,
    }


def _universe_return(
    universe_closes: Mapping[str, Mapping[Any, float]],
    date: Any,
    later_date: Any,
    members: Collection[str] | None = None,
) -> float | None:
    """ユニバース銘柄の date → later_date のリターンの単純平均。1 銘柄も無ければ None。

    members を渡すと、その銘柄だけで平均する（later_date に集合から外れていても終値があれば入れる）。
    """
    rets = []
    for code, series in universe_closes.items():
        if members is not None and code not in members:
            continue
        base, later = series.get(date), series.get(later_date)
        if base and later is not None:
            rets.append(later / base - 1)
    return _mean(rets)


def run_backtest(
    days: Sequence[Day],
    params: Mapping[str, Mapping[str, Any]] | None,
    strategy: str,
    closes: Mapping[str, Mapping[Any, float]],
    topix: Mapping[Any, float],
    calendar: Sequence[Any] | None = None,
    universe_closes: Mapping[str, Mapping[Any, float]] | None = None,
    universe_members: Mapping[Any, Collection[str]] | None = None,
) -> dict[str, Any]:
    """各営業日に screen を当て、strategy の候補のその後の成績を集計する。

    days は (営業日, screen に渡す行の一覧) を古い順に並べたもの。
    calendar は N 営業日後を数えるための営業日の一覧（古い順）。期間の後の営業日も含めると、
    期間の終わり近くの候補も N 営業日後まで数えられる。省くと days の営業日だけで数える。
    universe_closes は銘柄ごとの {営業日: 終値}。渡すと、候補のリターンから同じ日・同じ N の
    ユニバース全銘柄の平均リターンを引いた avg_excess_universe も集計する（渡さなければ None）。
    universe_members は {営業日: 銘柄コードの集合}。渡すと、候補日の平均はその日の集合に入る銘柄だけで
    計算する（N 営業日後に集合から外れていても、終値があれば入れる）。省くと全銘柄で平均する。
    戻り値は {"candidate_days", "unique_codes", "horizons": {N: 集計}}。
    """
    if strategy not in STRATEGIES:
        raise ValueError(f"strategy は kiyohara、endo、merged のどれか: {strategy}")
    dates = sorted(set(calendar or []) | {d for d, _ in days})
    index = {d: i for i, d in enumerate(dates)}
    per_h: dict[int, list[dict[str, float | None]]] = {n: [] for n in HORIZONS}
    candidate_days = 0
    codes: set[str] = set()
    for date, rows in days:
        i = index[date]
        if strategy == "merged":
            cands = screen_merged(rows, params).merged
        else:
            cands = getattr(screen(rows, params), strategy)
        if not cands:
            continue
        candidate_days += 1
        for c in cands:
            codes.add(c.code)
            series = closes.get(c.code, {})
            base = series.get(date)
            if not base:
                continue
            mdd = _max_drawdown(series, dates, i, base)
            for n in HORIZONS:
                if i + n >= len(dates):
                    continue
                later = series.get(dates[i + n])
                if later is None:
                    continue
                ret = later / base - 1
                t0, t1 = topix.get(date), topix.get(dates[i + n])
                excess = ret - (t1 / t0 - 1) if t0 and t1 is not None else None
                excess_universe = None
                if universe_closes is not None:
                    members = (
                        universe_members.get(date, ()) if universe_members is not None else None
                    )
                    u = _universe_return(universe_closes, date, dates[i + n], members)
                    excess_universe = ret - u if u is not None else None
                per_h[n].append(
                    {"ret": ret, "excess": excess, "excess_universe": excess_universe, "mdd": mdd}
                )
    return {
        "candidate_days": candidate_days,
        "unique_codes": len(codes),
        "horizons": {n: _summarize(per_h[n], n) for n in HORIZONS},
    }


def split_periods(
    business_days: Sequence[Any], start: Any, end: Any
) -> tuple[list[Any], list[Any]]:
    """start〜end の営業日を、前半（調整用）と後半（確認用）に半分に分ける。

    奇数なら前半を 1 日多くする。
    """
    inside = sorted(d for d in business_days if start <= d <= end)
    half = (len(inside) + 1) // 2
    return inside[:half], inside[half:]
