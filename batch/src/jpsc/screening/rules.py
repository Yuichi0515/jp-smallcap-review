"""小型株のユニバースと、清原流・遠藤流の候補のスコア。

定義は batch/tests/expected/README.md の「M2 のスクリーニングと短期見通し」。
DB に触らない純粋な関数。入力の行には price_days（日足の本数）がある前提。
"""

from __future__ import annotations

import copy
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

DEFAULT_PARAMS: dict[str, dict[str, Any]] = {
    "universe": {
        "max_market_cap": 10000000000,
        "markets": ["プライム", "スタンダード", "グロース"],
        "min_close": 100,
        "min_avg_turnover_20d": 10000000,
        "min_price_days": 60,
    },
    "kiyohara": {
        "min_net_cash_ratio": 0.5,
        "exclude_flags": ["burning_cash", "op_loss_streak"],
        "weights": {"net_cash_ratio": 0.5, "pbr": 0.3, "dividend_yield": 0.2},
        "top_n": 10,
    },
    "endo": {
        "min_sales_growth": 0.2,
        "min_op_growth": 0.0,
        "exclude_overheated": True,
        "weights": {"growth_rate": 0.4, "op_growth": 0.3, "psr": 0.3},
        "top_n": 10,
    },
}

_HOT = "過熱"
# 低いほど良い指標。それ以外は高いほど良い。
_LOWER_IS_BETTER = frozenset({"pbr", "psr", "cash_adjusted_per"})


@dataclass(frozen=True)
class Candidate:
    """候補 1 銘柄。reasons は指標ごとの {"metric", "value", "points"}。"""

    code: str
    score: float
    reasons: list[dict[str, Any]] = field(default_factory=list)


@dataclass(frozen=True)
class ScreeningResult:
    universe: list[str]
    excluded: dict[str, str]
    kiyohara: list[Candidate]
    endo: list[Candidate]


def merge_params(params: Mapping[str, Mapping[str, Any]] | None) -> dict[str, dict[str, Any]]:
    """区分（universe、kiyohara、endo）ごとに初期値へ上書きした条件セットを返す。"""
    merged = copy.deepcopy(DEFAULT_PARAMS)
    for section, values in (params or {}).items():
        if section in merged and values:
            merged[section].update(copy.deepcopy(dict(values)))
    return merged


def _exclusion_reason(s: Mapping[str, Any], p: Mapping[str, Any]) -> str | None:
    """ユニバースから除く理由（上から順に判定し、最初に当たったもの）。"""
    cap = s.get("market_cap")
    if cap is None or cap >= p["max_market_cap"]:
        return "market_cap"
    if s.get("market") not in p["markets"]:
        return "market"
    close = s.get("close")
    if close is None or close < p["min_close"]:
        return "close"
    turnover = s.get("avg_turnover_20d")
    if turnover is None or turnover < p["min_avg_turnover_20d"]:
        return "avg_turnover_20d"
    days = s.get("price_days")
    if days is None or days < p["min_price_days"]:
        return "price_days"
    if s.get("pbr") is None:
        return "pbr"
    return None


def _rank_points(rows: Sequence[Mapping[str, Any]], metric: str) -> dict[str, float]:
    """指標ごとの 0〜1 の順位点（値の無い銘柄は含めない）。"""
    sign = -1.0 if metric in _LOWER_IS_BETTER else 1.0
    vals = {r["code"]: sign * r[metric] for r in rows if r.get(metric) is not None}
    n = len(vals)
    if n == 1:
        return dict.fromkeys(vals, 1.0)
    out = {}
    for code, v in vals.items():
        worse = sum(1 for o in vals.values() if o < v)
        ties = sum(1 for o in vals.values() if o == v) - 1
        out[code] = (worse + ties / 2) / (n - 1)
    return out


def _score(
    rows: Sequence[Mapping[str, Any]], weights: Mapping[str, float], top_n: int
) -> list[Candidate]:
    total = sum(weights.values())
    ranks = {m: _rank_points(rows, m) for m in weights}
    cands = []
    for r in rows:
        reasons = []
        for metric, w in weights.items():
            pt = ranks[metric].get(r["code"])
            points = 0.0 if pt is None else 100 * w * pt / total
            reasons.append({"metric": metric, "value": r.get(metric), "points": points})
        cands.append(Candidate(r["code"], sum(x["points"] for x in reasons), reasons))
    cands.sort(key=lambda c: (-c.score, c.code))
    return cands[:top_n]


def _kiyohara_filter(s: Mapping[str, Any], p: Mapping[str, Any]) -> bool:
    ratio = s.get("net_cash_ratio")
    if ratio is None or ratio < p["min_net_cash_ratio"]:
        return False
    return not set(s.get("flags") or []) & set(p["exclude_flags"])


def _endo_filter(s: Mapping[str, Any], p: Mapping[str, Any]) -> bool:
    growth, op = s.get("growth_rate"), s.get("op_growth")
    if growth is None or growth < p["min_sales_growth"]:
        return False
    if op is None or op < p["min_op_growth"]:
        return False
    return not (p["exclude_overheated"] and s.get("temperature") == _HOT)


def screen(
    stocks: Sequence[Mapping[str, Any]],
    params: Mapping[str, Mapping[str, Any]] | None = None,
) -> ScreeningResult:
    """ユニバースを作り、清原流と遠藤流の候補をスコア順に選ぶ。"""
    p = merge_params(params)
    members: list[Mapping[str, Any]] = []
    excluded: dict[str, str] = {}
    for s in sorted(stocks, key=lambda x: x["code"]):
        reason = _exclusion_reason(s, p["universe"])
        if reason:
            excluded[s["code"]] = reason
        else:
            members.append(s)
    kp, ep = p["kiyohara"], p["endo"]
    kiyohara = _score([s for s in members if _kiyohara_filter(s, kp)], kp["weights"], kp["top_n"])
    endo = _score([s for s in members if _endo_filter(s, ep)], ep["weights"], ep["top_n"])
    return ScreeningResult([s["code"] for s in members], excluded, kiyohara, endo)
