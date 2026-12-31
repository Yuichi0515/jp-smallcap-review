"""決算後の仮説の自動検証の、判定と通知の組み立て。

判定と通知の組み立ては DB に触らない純粋な関数。取得と保存は supabase を受け取る関数。
判定は固定の 3 つ（営業減益、会社予想の下方修正、仮説を立ててからの株価下落）。
"""

from __future__ import annotations

import datetime as dt
from typing import Any

JST = dt.timezone(dt.timedelta(hours=9))
CHECK_DAYS = 4  # 対象日の 4 日前から対象日まで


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


def _created_day(h: dict[str, Any]) -> str:
    """仮説を作った日（日本時間）。"""
    created = dt.datetime.fromisoformat(str(h["created_at"]))
    if created.tzinfo is None:
        created = created.replace(tzinfo=dt.UTC)
    return created.astimezone(JST).date().isoformat()


def _close(supabase: Any, code: str, day: str) -> float | None:
    """day 以前でいちばん新しい終値。"""
    rows = (
        supabase.table("adjusted_prices")
        .select("*")
        .eq("code", code)
        .lte("trade_date", day)
        .order("trade_date", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    return _num(rows[0].get("close")) if rows else None


def hypothesis_check_rows(supabase: Any, user_id: str, date: str) -> list[dict[str, Any]]:
    """記録する行（hypothesis_checks）の一覧。仮説と開示日ごとに 1 行。"""
    start = (dt.date.fromisoformat(date) - dt.timedelta(days=CHECK_DAYS)).isoformat()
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
        created = _created_day(h)
        statements = (
            supabase.table("financial_statements")
            .select("*")
            .eq("code", code)
            .lte("disclosed_date", date)
            .order("disclosed_date", desc=True)
            .execute()
            .data
            or []
        )
        # 同じ開示日に複数行あるときは、先に並んだ 1 行を使う
        by_date: dict[str, dict[str, Any]] = {}
        for r in statements:
            by_date.setdefault(str(r["disclosed_date"]), r)
        dates = sorted(by_date, reverse=True)
        for i, d in enumerate(dates):
            if d < start or d <= created:
                break
            metrics = supabase.table("metrics_daily").select("*").eq("code", code).gte(
                "metric_date", d
            ).lte("metric_date", date).order("metric_date").limit(1).execute().data or [{}]
            metric = metrics[0]
            before = by_date[dates[i + 1]] if i + 1 < len(dates) else {}
            values = {
                "op_growth": _num(metric.get("op_growth")),
                "sales_growth": _num(metric.get("growth_rate")),
                "forecast_op_before": _num(before.get("forecast_op_income")),
                "forecast_op_now": _num(by_date[d].get("forecast_op_income")),
                "price_start": _close(supabase, code, created),
                "price_now": _close(supabase, code, date),
            }
            verdict, reasons = judge(values)
            out.append(
                {
                    "user_id": user_id,
                    "hypothesis_id": h["id"],
                    "code": code,
                    "disclosed_date": d,
                    **values,
                    "verdict": verdict,
                    "reasons": reasons,
                }
            )
    return out


def save_hypothesis_checks(supabase: Any, user_id: str, rows: list[dict[str, Any]]) -> None:
    """(hypothesis_id, disclosed_date) で upsert する。2 回動かしても行は増えない。"""
    if rows:
        supabase.table("hypothesis_checks").upsert(
            [{**r, "user_id": user_id} for r in rows], on_conflict="hypothesis_id,disclosed_date"
        ).execute()


def stock_names(supabase: Any, rows: list[dict[str, Any]]) -> dict[str, str]:
    """行の銘柄コードから銘柄名。"""
    codes = sorted({r["code"] for r in rows})
    if not codes:
        return {}
    stocks = supabase.table("stocks").select("*").in_("code", codes).execute().data or []
    return {s["code"]: s["name"] for s in stocks}
