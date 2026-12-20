"""仮説の破棄条件に触れたときの通知。

状態が open の仮説の銘柄で、対象日の metrics_daily を、対象日より前でいちばん新しい行と比べる。
- 営業減益: 前の行の op_growth が 0 以上か null で、対象日の op_growth が 0 未満になった
- バリュートラップの旗: 前の行に無かった burning_cash・no_return・op_loss_streak が点いた
対象日の行や、比べる前の行が無い銘柄は判定しない（通知だけで、仮説の状態は変えない）。
"""

from __future__ import annotations

from typing import Any

FLAG_LABELS = {
    "burning_cash": "営業 CF が 2 期連続マイナス",
    "no_return": "還元なし",
    "op_loss_streak": "営業赤字の連続",
}


def _metric_rows(supabase: Any, code: str) -> Any:
    return supabase.table("metrics_daily").select("*").eq("code", code)


def _item(
    h: dict[str, Any], name: str, label: str, key: str, date: str, detail: dict[str, Any]
) -> dict[str, Any]:
    return {
        "type": "hypothesis_break",
        "priority": "high",
        "code": h["code"],
        "title": f"{name}: 仮説の破棄条件に触れました（{label}）",
        "body": None,
        "dedupe_key": f"hypothesis_break:{h['id']}:{key}:{date}",
        "detail": {"hypothesis_id": h["id"], **detail},
    }


def hypothesis_break_notifications(supabase: Any, user_id: str, date: str) -> list[dict[str, Any]]:
    """open の仮説の銘柄で、営業減益と新しいバリュートラップの旗があれば通知を作る。"""
    hypotheses = (
        supabase.table("hypotheses")
        .select("*")
        .eq("user_id", user_id)
        .eq("status", "open")
        .execute()
        .data
        or []
    )
    out: list[dict[str, Any]] = []
    for h in hypotheses:
        code = h["code"]
        today = _metric_rows(supabase, code).eq("metric_date", date).execute().data or []
        if not today:
            continue
        before = _metric_rows(supabase, code).lt("metric_date", date)
        prev = before.order("metric_date", desc=True).limit(1).execute().data or []
        if not prev:
            continue
        stock = supabase.table("stocks").select("name").eq("code", code).execute().data or []
        name = stock[0]["name"] if stock else code

        now_growth, was_growth = today[0].get("op_growth"), prev[0].get("op_growth")
        declined = now_growth is not None and float(now_growth) < 0
        was_ok = was_growth is None or float(was_growth) >= 0
        if declined and was_ok:
            pct = f"{round(float(now_growth) * 100, 1):g}%"
            detail = {"op_growth": now_growth}
            out.append(_item(h, name, f"営業減益 {pct}", "op_decline", date, detail))

        now_flags = today[0].get("flags") or []
        was_flags = prev[0].get("flags") or []
        for flag, label in FLAG_LABELS.items():
            if flag in now_flags and flag not in was_flags:
                out.append(_item(h, name, label, flag, date, {"flag": flag}))
    return out
