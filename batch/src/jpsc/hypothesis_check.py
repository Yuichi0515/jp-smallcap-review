"""決算後の仮説の自動検証。

状態が open の仮説の銘柄で決算が開示されたら、その決算で仮説が順調か要注意かを記録して通知する。
判定は固定の 3 つ（営業減益、会社予想の下方修正、仮説を立ててからの株価下落）。
仮説の状態は変えない（維持・修正・破棄を決めるのは本人）。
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


def _created_day(h: dict[str, Any]) -> str:
    """仮説を作った日（日本時間）。"""
    created = dt.datetime.fromisoformat(str(h["created_at"]))
    if created.tzinfo is None:
        created = created.replace(tzinfo=dt.UTC)
    return created.astimezone(JST).date().isoformat()


def _close(supabase: Any, code: str, day: str) -> float | None:
    """day 以前でいちばん新しい終値。"""
    rows = (
        supabase.table("daily_prices")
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


def judge(
    op_growth: float | None,
    forecast_before: float | None,
    forecast_now: float | None,
    price_start: float | None,
    price_now: float | None,
) -> list[str]:
    """要注意の理由の一覧。空なら順調。"""
    reasons = []
    if op_growth is not None and op_growth < 0:
        reasons.append(f"営業減益 {_percent(op_growth)}")
    if forecast_before is not None and forecast_now is not None and forecast_now < forecast_before:
        reasons.append(
            "会社予想の営業利益を下方修正"
            f"（{_oku(forecast_before)} 億円 → {_oku(forecast_now)} 億円）"
        )
    if price_start and price_now is not None and price_now * 10 <= price_start * 8:
        reasons.append(f"仮説を立ててから株価 {_percent(price_now / price_start - 1)}")
    return reasons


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
            metric = (
                supabase.table("metrics_daily")
                .select("*")
                .eq("code", code)
                .gte("metric_date", d)
                .lte("metric_date", date)
                .order("metric_date")
                .limit(1)
                .execute()
                .data
                or [{}]
            )[0]
            before = by_date[dates[i + 1]] if i + 1 < len(dates) else {}
            op_growth = _num(metric.get("op_growth"))
            forecast_before = _num(before.get("forecast_op_income"))
            forecast_now = _num(by_date[d].get("forecast_op_income"))
            price_start = _close(supabase, code, created)
            price_now = _close(supabase, code, date)
            reasons = judge(op_growth, forecast_before, forecast_now, price_start, price_now)
            out.append(
                {
                    "user_id": user_id,
                    "hypothesis_id": h["id"],
                    "code": code,
                    "disclosed_date": d,
                    "op_growth": op_growth,
                    "sales_growth": _num(metric.get("growth_rate")),
                    "forecast_op_before": forecast_before,
                    "forecast_op_now": forecast_now,
                    "price_start": price_start,
                    "price_now": price_now,
                    "verdict": "warning" if reasons else "on_track",
                    "reasons": reasons,
                }
            )
    return out


def save_hypothesis_checks(supabase: Any, rows: list[dict[str, Any]]) -> None:
    """(hypothesis_id, disclosed_date) で upsert する。2 回動かしても行は増えない。"""
    if rows:
        supabase.table("hypothesis_checks").upsert(
            rows, on_conflict="hypothesis_id,disclosed_date"
        ).execute()


def hypothesis_check_notifications(
    rows: list[dict[str, Any]], names: dict[str, str]
) -> list[dict[str, Any]]:
    """行ごとに通知を 1 件作る。names は銘柄コードから銘柄名。"""
    out = []
    for r in rows:
        name = names.get(r["code"], r["code"])
        label = "要注意: " + "、".join(r["reasons"]) if r["reasons"] else "順調"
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


def stock_names(supabase: Any, rows: list[dict[str, Any]]) -> dict[str, str]:
    """行の銘柄コードから銘柄名。"""
    codes = sorted({r["code"] for r in rows})
    if not codes:
        return {}
    stocks = supabase.table("stocks").select("*").in_("code", codes).execute().data or []
    return {s["code"]: s["name"] for s in stocks}
