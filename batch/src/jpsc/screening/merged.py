"""合流戦略（清原流＋遠藤流）の候補の選定。

定義は batch/tests/expected/README.md の「合流戦略」。
DB に触らない純粋な関数。どの条件も固定の必須にせず、条件セットの値で扱いを変える。
ユニバースの判定と順位点は rules.py のものを使い回す。
"""

from __future__ import annotations

import copy
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from jpsc.screening.rules import Candidate, _exclusion_reason, _rank_points

DEFAULT_MERGED_PARAMS: dict[str, dict[str, Any]] = {
    "universe": {
        "max_market_cap": 30000000000,
        "markets": ["プライム", "スタンダード", "グロース"],
        "min_close": 100,
        "min_avg_turnover_20d": 10000000,
        "min_price_days": 60,
    },
    "merged": {
        "conditions": {
            "net_cash_ratio": {"mode": "penalty", "min": 0.0, "penalty": 10},
            "growth_rate": {"mode": "penalty", "min": 0.1, "penalty": 10},
            "op_growth": {"mode": "penalty", "min": 0.0, "penalty": 10},
            "per": {"mode": "penalty", "penalty": 10},
            "burning_cash": {"mode": "penalty", "penalty": 20},
            "op_loss_streak": {"mode": "penalty", "penalty": 20},
            "overheated": {"mode": "penalty", "penalty": 20},
        },
        "future": {
            "listed_years": {"points": 25, "max": 5},
            "founder_active": {"points": 25},
            "owner_ratio": {"points": 20, "min": 0.1},
            "uptrend": {"points": 20, "min_position_52w": 0.5},
            "average_age": {"points": 10, "max": 38},
        },
        "weights": {
            "cash_adjusted_per": 0.3,
            "future_score": 0.3,
            "growth_rate": 0.1,
            "op_growth": 0.1,
            "net_cash_ratio": 0.2,
        },
        "top_n": 10,
    },
}

MODES = ("required", "penalty", "off")
_HOT = "過熱"
YES, NO, UNKNOWN = "当てはまる", "当てはまらない", "不明"


@dataclass(frozen=True)
class MergedResult:
    """universe は全体。ほかは required で残った銘柄だけ。"""

    universe: list[str]
    cash_adjusted_per: dict[str, float | None]
    future_score: dict[str, float]
    unmet: dict[str, list[str]]
    merged: list[Candidate] = field(default_factory=list)


def _deep_update(base: dict[str, Any], over: Mapping[str, Any]) -> None:
    for key, value in over.items():
        if isinstance(value, Mapping) and isinstance(base.get(key), dict):
            _deep_update(base[key], value)
        else:
            base[key] = copy.deepcopy(value)


def merge_merged_params(params: Mapping[str, Any] | None) -> dict[str, Any]:
    """初期値に項目ごとに深く上書きした条件セットを返す。mode が不正なら ValueError。"""
    out = copy.deepcopy(DEFAULT_MERGED_PARAMS)
    _deep_update(out, params or {})
    for name, cond in out["merged"]["conditions"].items():
        if cond.get("mode") not in MODES:
            raise ValueError(f"mode は {', '.join(MODES)} のどれか: {name}={cond.get('mode')!r}")
    return out


def _cash_adjusted_per(s: Mapping[str, Any]) -> float | None:
    per, ratio = s.get("per"), s.get("net_cash_ratio")
    if per is None or ratio is None:
        return None
    return per * (1 - ratio)


def _condition_met(name: str, s: Mapping[str, Any], c: Mapping[str, Any]) -> bool:
    """条件を満たすか。値が無いときは満たさない（体温が無いときは過熱でない）。"""
    if name in ("net_cash_ratio", "growth_rate", "op_growth"):
        v = s.get(name)
        return v is not None and v >= c["min"]
    if name == "per":
        return s.get("per") is not None
    if name == "overheated":
        return s.get("temperature") != _HOT
    return name not in (s.get("flags") or [])


def _judge(checks: Sequence[bool | None]) -> str:
    """チェック（None は値なし）から当てはまりを決める。外れが 1 つでもあれば当てはまらない。"""
    if any(ok is False for ok in checks):
        return NO
    return UNKNOWN if any(ok is None for ok in checks) else YES


def _check(v: Any, test: Any) -> bool | None:
    return None if v is None else bool(test(v))


def _future_item(name: str, s: Mapping[str, Any], c: Mapping[str, Any]) -> tuple[Any, str]:
    """将来性 1 項目の（値, 当てはまり）。値が無い項目は不明（当てはまらない扱い）。"""
    if name == "uptrend":
        gap, pos = s.get("ma_gap_25d"), s.get("position_52w")
        checks = [_check(gap, lambda x: x > 0), _check(pos, lambda x: x >= c["min_position_52w"])]
        return {"ma_gap_25d": gap, "position_52w": pos}, _judge(checks)
    v = s.get(name)
    tests = {
        "listed_years": lambda x: x <= c.get("max"),
        "founder_active": lambda x: x is True,
        "owner_ratio": lambda x: x >= c.get("min"),
        "average_age": lambda x: x <= c.get("max"),
    }
    return v, _judge([_check(v, tests[name])])


def _future(
    s: Mapping[str, Any], future: Mapping[str, Mapping[str, Any]]
) -> tuple[float, list[dict[str, Any]]]:
    total = sum(c["points"] for c in future.values())
    got = 0.0
    reasons = []
    for name, c in future.items():
        value, result = _future_item(name, s, c)
        pts = c["points"] if result == YES else 0
        got += pts
        reasons.append(
            {"kind": "future", "metric": name, "value": value, "result": result, "points": pts}
        )
    return (100 * got / total if total else 0.0), reasons


def screen_merged(
    rows: Sequence[Mapping[str, Any]], params: Mapping[str, Any] | None = None
) -> MergedResult:
    """合流戦略のユニバースを作り、スコア順に候補を選ぶ。"""
    p = merge_merged_params(params)
    mp = p["merged"]
    members = [
        s for s in sorted(rows, key=lambda x: x["code"]) if not _exclusion_reason(s, p["universe"])
    ]
    kept: list[dict[str, Any]] = []
    unmet: dict[str, list[str]] = {}
    penalties: dict[str, list[tuple[str, float]]] = {}
    for s in members:
        failed = [
            (n, c)
            for n, c in mp["conditions"].items()
            if c["mode"] != "off" and not _condition_met(n, s, c)
        ]
        if any(c["mode"] == "required" for _, c in failed):
            continue
        hit = sorted((n, c["penalty"]) for n, c in failed)
        unmet[s["code"]] = [n for n, _ in hit]
        penalties[s["code"]] = hit
        score, future_reasons = _future(s, mp["future"])
        kept.append(
            {
                **s,
                "cash_adjusted_per": _cash_adjusted_per(s),
                "future_score": score,
                "_future_reasons": future_reasons,
            }
        )

    weights = mp["weights"]
    total = sum(weights.values())
    ranks = {m: _rank_points(kept, m) for m in weights}
    cands = []
    for r in kept:
        code = r["code"]
        reasons: list[dict[str, Any]] = []
        for metric, w in weights.items():
            pt = ranks[metric].get(code)
            pts = 0.0 if pt is None or not total else 100 * w * pt / total
            reasons.append(
                {"kind": "metric", "metric": metric, "value": r.get(metric), "points": pts}
            )
        for name, penalty in penalties[code]:
            reasons.append(
                {"kind": "penalty", "metric": name, "value": r.get(name), "points": -penalty}
            )
        score = sum(x["points"] for x in reasons)
        reasons.extend(r["_future_reasons"])
        cands.append(Candidate(code, score, reasons))
    cands.sort(key=lambda c: (-c.score, c.code))
    return MergedResult(
        universe=[s["code"] for s in members],
        cash_adjusted_per={r["code"]: r["cash_adjusted_per"] for r in kept},
        future_score={r["code"]: r["future_score"] for r in kept},
        unmet=unmet,
        merged=cands[: mp["top_n"]],
    )
