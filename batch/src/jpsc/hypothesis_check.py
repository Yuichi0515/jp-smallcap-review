"""決算後の仮説の自動検証の、判定と通知の組み立て。

DB には触らない純粋な関数だけを持つ（取得と保存は別の issue）。
判定は固定の 3 つ（営業減益、会社予想の下方修正、仮説を立ててからの株価下落）。
"""

from __future__ import annotations

from typing import Any


def _num(value: Any) -> float | None:
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _percent(ratio: float) -> str:
    return f"{round(ratio * 100, 1):.1f}%"


def _oku(value: float) -> str:
    return f"{round(value / 1e8, 1):.1f}"


def judge(row: dict[str, Any]) -> tuple[str, list[str]]:
    """判定と理由の一覧。当たりがなければ ("on_track", [])。値が null の判定は飛ばす。"""
    op_growth = _num(row.get("op_growth"))
    before = _num(row.get("forecast_op_before"))
    now = _num(row.get("forecast_op_now"))
    price_start = _num(row.get("price_start"))
    price_now = _num(row.get("price_now"))

    reasons: list[str] = []
    if op_growth is not None and op_growth < 0:
        reasons.append(f"営業減益 {_percent(op_growth)}")
    if before is not None and now is not None and now < before:
        reasons.append(f"会社予想の営業利益を下方修正（{_oku(before)} 億円 → {_oku(now)} 億円）")
    # 20% 以上の下落。浮動小数の誤差を避けるため整数の比で比べる
    if price_start and price_now is not None and price_now * 10 <= price_start * 8:
        reasons.append(f"仮説を立ててから株価 {_percent(price_now / price_start - 1)}")
    return ("warning", reasons) if reasons else ("on_track", [])


def hypothesis_check_notifications(
    rows: list[dict[str, Any]], names: dict[str, str]
) -> list[dict[str, Any]]:
    """行ごとに通知を 1 件作る。names は銘柄コードから銘柄名。"""
    out = []
    for r in rows:
        name = names.get(r["code"], r["code"])
        reasons = r.get("reasons") or []
        label = "要注意: " + "、".join(reasons) if reasons else "順調"
        out.append(
            {
                "type": "hypothesis_check",
                "priority": "mid",
                "code": r["code"],
                "title": f"{name}: 決算後の仮説の検証（{label}）",
                "body": None,
                "dedupe_key": f"hypothesis_check:{r['hypothesis_id']}:{r['disclosed_date']}",
                "detail": {"hypothesis_id": r["hypothesis_id"], "verdict": r["verdict"]},
            }
        )
    return out
