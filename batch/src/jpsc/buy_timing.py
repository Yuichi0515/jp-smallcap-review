"""買いどきの通知。段階に分けた購入計画（plan_steps）の、これから買う段階を毎営業日の終値で確かめる。

100 株未満の段階は証券会社で指値を使えないため、アプリが終値を見て知らせる。注文は人間が出す。
通知の一覧は catalyst.run が保存する。
"""

from __future__ import annotations

from typing import Any


def _yen(value: float) -> str:
    return f"{value:,.0f}"


def _waiting_steps(supabase: Any, user_id: str) -> list[dict[str, Any]]:
    return (
        supabase.table("plan_steps")
        .select("*")
        .eq("user_id", user_id)
        .eq("status", "waiting")
        .order("position")
        .execute()
        .data
        or []
    )


def cancel_expired_steps(supabase: Any, user_id: str, date: str) -> int:
    """期限を過ぎた段階を取りやめにする。古い分析のまま買わないため。件数を返す。"""
    expired = [s["id"] for s in _waiting_steps(supabase, user_id) if str(s["valid_until"]) < date]
    if expired:
        supabase.table("plan_steps").update({"status": "cancelled"}).in_("id", expired).execute()
    return len(expired)


def buy_timing_notifications(
    supabase: Any, user_id: str, plans: list[dict[str, Any]], date: str
) -> list[dict[str, Any]]:
    """終値が決めた値段以下になった段階。「買った」か取りやめにするまで、段階ごとに 1 日 1 件。

    plans は load_plans の結果（保有・監視の計画に、その日の終値を付けたもの）。
    保有の損切りラインを割った日は、買い増しを勧めない。
    """
    by_id = {p.get("id"): p for p in plans}
    out = []
    for s in _waiting_steps(supabase, user_id):
        plan = by_id.get(s["plan_id"])
        if plan is None or s["when_kind"] != "price_below" or str(s["valid_until"]) < date:
            continue
        close, price = float(plan["close"]), float(s["price"])
        if close > price or close > float(s["max_price"]):
            continue
        if plan["status"] == "holding":
            stop = float(plan["entry_price"]) * (100 - float(plan["stop_loss_pct"])) / 100
            if close < stop:
                continue
        how = (
            f"{_yen(price)} 円の指値が約定したかを確かめてください"
            if s["order_kind"] == "limit"
            else f"買うなら、翌営業日の朝 7 時までに成行で {s['qty']:,} 株を注文してください"
        )
        out.append(
            {
                "type": "buy_timing",
                "priority": "high",
                "code": plan["code"],
                "title": f"{plan['name']}（{plan['code']}）計画の {s['position']} 回目の値段になりました",
                "body": f"終値 {_yen(close)} 円、買う値段 {_yen(price)} 円以下。{how}",
                "dedupe_key": f"buy_timing:{s['id']}:{date}",
                "detail": {"plan_id": s["plan_id"], "step_id": s["id"], "close": close},
            }
        )
    return out
