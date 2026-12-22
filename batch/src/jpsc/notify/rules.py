"""通知の判定（損切り、目標、出来高、清原流、新規候補、振り返り）。

定義は batch/tests/expected/README.md の「M4 の通知」。
DB に触らない純粋な関数。結果は notifications テーブルの 1 行に対応する dict の一覧。
"""

from __future__ import annotations

import calendar
import copy
from collections.abc import Mapping, Sequence
from datetime import date as Date
from typing import Any

DEFAULT_RULES: dict[str, dict[str, Any]] = {
    "stop_loss": {"enabled": True, "priority": "high", "near_stop_pct": 0.03},
    "target": {"enabled": True, "priority": "high"},
    "new_candidate": {"enabled": True, "priority": "mid"},
    "kiyohara_change": {"enabled": True, "priority": "mid"},
    "volume_surge": {"enabled": True, "priority": "mid", "ratio": 3.0, "days": 20},
    "review_due": {"enabled": True, "priority": "low", "weekly_weekday": 4, "monthly": True},
}

# 浮動小数点の誤差で境界の判定がぶれないための余裕
_EPSILON = 1e-9
_DIGITS = 6
_HOLDING_ONLY = "holding"
_WATCHING = ("holding", "planned")
_MAX_BODY_CODES = 20  # FCM の 1 通の上限（4KB）を超えないよう、本文に出す銘柄数を絞る


def merge_rules(rules: str | Mapping[str, Mapping[str, Any]] | None) -> dict[str, dict[str, Any]]:
    """`"default"` なら初期値、オブジェクトなら種類ごとに初期値へ上書きした設定を返す。"""
    merged = copy.deepcopy(DEFAULT_RULES)
    if isinstance(rules, Mapping):
        for kind, override in rules.items():
            if kind in merged and isinstance(override, Mapping):
                merged[kind].update(override)
    return merged


def _yen(value: float) -> str:
    return f"{value:,.0f}"


def _to_date(value: Date | str) -> Date:
    return value if isinstance(value, Date) else Date.fromisoformat(value)


def _item(
    kind: str,
    code: str | None,
    day: Date,
    cfg: Mapping[str, Any],
    title: str,
    body: str | None,
    detail: dict[str, Any],
) -> dict[str, Any]:
    key = f"{kind}:{code}:{day.isoformat()}" if code else f"{kind}:{day.isoformat()}"
    return {
        "type": kind,
        "code": code,
        "priority": cfg["priority"],
        "title": title,
        "body": body,
        "detail": detail,
        "dedupe_key": key,
    }


def _stop_loss(plan: Mapping[str, Any], day: Date, cfg: Mapping[str, Any]):
    if plan["status"] != _HOLDING_ONLY or plan.get("close") in (None, 0):
        return None
    close = plan["close"]
    stop = plan["entry_price"] * (100 - plan["stop_loss_pct"]) / 100
    distance = (close - stop) / close
    broken = close < stop
    if not broken and distance > cfg["near_stop_pct"] + _EPSILON:
        return None
    head = f"{plan['name']}（{plan['code']}）"
    title = f"{head}損切りライン割れ" if broken else f"{head}損切りまで {distance * 100:.1f}%"
    return _item(
        "stop_loss",
        plan["code"],
        day,
        cfg,
        title,
        f"終値 {_yen(close)} 円、損切りライン {_yen(stop)} 円",
        {
            "state": "broken" if broken else "near",
            "close": close,
            "stop_price": stop,
            "stop_distance": round(distance, _DIGITS),
        },
    )


def _target(plan: Mapping[str, Any], day: Date, cfg: Mapping[str, Any]):
    target = plan.get("target_price")
    close = plan.get("close")
    if plan["status"] != _HOLDING_ONLY or target is None or close is None or close < target:
        return None
    return _item(
        "target",
        plan["code"],
        day,
        cfg,
        f"{plan['name']}（{plan['code']}）目標価格に到達",
        f"終値 {_yen(close)} 円、目標価格 {_yen(target)} 円",
        {"close": close, "target_price": target},
    )


def _volume_surge(plan: Mapping[str, Any], vols: Sequence[float] | None, day: Date, cfg):
    days = int(cfg["days"])
    if not vols or len(vols) < days + 1:
        return None
    today = vols[-1]
    prev = vols[-(days + 1) : -1]
    avg = sum(prev) / days
    if avg <= 0:
        return None
    ratio = today / avg
    if ratio < cfg["ratio"] - _EPSILON:
        return None
    return _item(
        "volume_surge",
        plan["code"],
        day,
        cfg,
        f"{plan['name']}（{plan['code']}）出来高が {days} 日平均の {ratio:.1f} 倍",
        f"出来高 {_yen(today)} 株（{days} 日平均 {_yen(avg)} 株）",
        {"volume": today, "avg_volume": avg, "volume_ratio": round(ratio, _DIGITS)},
    )


def _kiyohara(plan: Mapping[str, Any], levels: Sequence[str | None] | None, day: Date, cfg):
    if not levels or len(levels) < 2 or levels[0] is None or levels[1] is None:
        return None
    prev, now = levels[0], levels[1]
    if prev == "none" and now == "ultimate_1x":
        state, text = "entered", "究極の 1 倍超えに入りました"
    elif prev == "ultimate_1x" and now == "none":
        state, text = "exited", "究極の 1 倍超えから外れました"
    else:
        return None
    return _item(
        "kiyohara_change",
        plan["code"],
        day,
        cfg,
        f"{plan['name']}（{plan['code']}）{text}",
        None,
        {"state": state, "level": now},
    )


def _new_candidate(candidates: Mapping[str, Any] | None, day: Date, cfg):
    if not candidates or not candidates.get("previous"):
        return None
    today, previous = candidates["today"], candidates["previous"]
    new = {
        s: [c for c in today.get(s, []) if c not in set(previous.get(s, []))]
        for s in ("kiyohara", "endo")
    }
    count = len(new["kiyohara"]) + len(new["endo"])
    if count == 0:
        return None
    labels = {"kiyohara": "清原流", "endo": "遠藤流"}
    names = candidates.get("names") or {}
    parts = []
    for s in ("kiyohara", "endo"):
        if not new[s]:
            continue
        shown = ", ".join(names.get(c) or c for c in new[s][:_MAX_BODY_CODES])
        rest = len(new[s]) - _MAX_BODY_CODES
        parts.append(f"{labels[s]}: {shown}" + (f" ほか {rest} 銘柄" if rest > 0 else ""))
    body = " / ".join(parts)
    return _item("new_candidate", None, day, cfg, f"新規候補 {count} 銘柄", body, new)


def _is_last_weekday_of_month(day: Date) -> bool:
    last = calendar.monthrange(day.year, day.month)[1]
    d = Date(day.year, day.month, last)
    while d.weekday() >= 5:
        d = d.replace(day=d.day - 1)
    return d == day


def _review_due(day: Date, cfg):
    kinds = []
    if day.weekday() == cfg["weekly_weekday"]:
        kinds.append("weekly")
    if cfg.get("monthly") and _is_last_weekday_of_month(day):
        kinds.append("monthly")
    if not kinds:
        return None
    title = {
        ("weekly",): "週次の振り返りの日",
        ("monthly",): "月次の振り返りの日",
        ("weekly", "monthly"): "週次と月次の振り返りの日",
    }[tuple(kinds)]
    return _item("review_due", None, day, cfg, title, None, {"kinds": kinds})


def judge(
    date: Date | str,
    rules: str | Mapping[str, Mapping[str, Any]] | None,
    plans: Sequence[Mapping[str, Any]],
    volumes: Mapping[str, Sequence[float]],
    kiyohara_levels: Mapping[str, Sequence[str | None]],
    candidates: Mapping[str, Any] | None,
) -> list[dict[str, Any]]:
    """その日に作るべき通知の一覧を返す（dedupe_key の順）。"""
    day = _to_date(date)
    cfg = merge_rules(rules)
    out: list[dict[str, Any] | None] = []

    for plan in plans:
        if plan["status"] not in _WATCHING:
            continue
        code = plan["code"]
        if cfg["stop_loss"]["enabled"]:
            out.append(_stop_loss(plan, day, cfg["stop_loss"]))
        if cfg["target"]["enabled"]:
            out.append(_target(plan, day, cfg["target"]))
        if cfg["volume_surge"]["enabled"]:
            out.append(_volume_surge(plan, volumes.get(code), day, cfg["volume_surge"]))
        if cfg["kiyohara_change"]["enabled"]:
            out.append(_kiyohara(plan, kiyohara_levels.get(code), day, cfg["kiyohara_change"]))
    if cfg["new_candidate"]["enabled"]:
        out.append(_new_candidate(candidates, day, cfg["new_candidate"]))
    if cfg["review_due"]["enabled"]:
        out.append(_review_due(day, cfg["review_due"]))

    return sorted((n for n in out if n), key=lambda n: n["dedupe_key"])
