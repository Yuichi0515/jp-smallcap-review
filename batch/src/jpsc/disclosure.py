"""適時開示系の通知。保有・監視の銘柄に、決算数値の更新やアクティビスト以外の大量保有報告があれば通知する。

本文は TDnet で本人が確認する（TDnet の公開ページは自動で読まない）。
通知の一覧は catalyst.run が apply_rules に通す。
"""

from __future__ import annotations

import datetime as dt
from typing import Any

JST = dt.timezone(dt.timedelta(hours=9))
DISCLOSURE_DAYS = 4  # 対象日の 4 日前から対象日まで
TDNET_URL = "https://www.release.tdnet.info/inbs/I_main_00.html"
EARNINGS_BODY = f"本文は TDnet で確認してください: {TDNET_URL}"


def _oku(value: Any) -> str:
    """円の金額を億円（小数 1 桁に四捨五入）にした文字列。null や数でない値は「不明」。"""
    if value is None:
        return "不明"
    try:
        return f"{round(float(value) / 1e8, 1):.1f}"
    except (TypeError, ValueError):
        return "不明"


def _percent(ratio: Any) -> str | None:
    if ratio is None:
        return None
    return f"{round(float(ratio) * 100, 2):g}%"


def earnings_update_notifications(
    supabase: Any, plans: list[dict[str, Any]], date: str
) -> list[dict[str, Any]]:
    """対象日の 4 日前から対象日までに決算の数値が開示された銘柄。銘柄と開示日ごとに 1 件。"""
    start = (dt.date.fromisoformat(date) - dt.timedelta(days=DISCLOSURE_DAYS)).isoformat()
    names = {p["code"]: p["name"] for p in plans}
    if not names:
        return []
    rows = (
        supabase.table("financial_statements")
        .select("*")
        .in_("code", list(names))
        .gte("disclosed_date", start)
        .lte("disclosed_date", date)
        .order("disclosed_date")
        .execute()
        .data
        or []
    )
    # 同じ開示日に複数行あるときは、先に並んだ 1 行を使う
    first: dict[tuple[str, str], dict[str, Any]] = {}
    for r in rows:
        first.setdefault((r["code"], str(r["disclosed_date"])), r)
    out = []
    for (code, disclosed), r in first.items():
        title = (
            f"{names[code]}: 決算の数値が出ました"
            f"（売上 {_oku(r.get('sales'))} 億円、営業利益 {_oku(r.get('op_income'))} 億円）"
        )
        out.append(
            {
                "type": "disclosure_earnings",
                "priority": "mid",
                "code": code,
                "title": title,
                "body": EARNINGS_BODY,
                "dedupe_key": f"disclosure_earnings:{code}:{disclosed}",
                "detail": {
                    "disclosed_date": disclosed,
                    "doc_type": r.get("doc_type"),
                    "sales": r.get("sales"),
                    "op_income": r.get("op_income"),
                    "forecast_op_income": r.get("forecast_op_income"),
                },
            }
        )
    return out


def large_holding_notifications(
    supabase: Any, plans: list[dict[str, Any]], date: str
) -> list[dict[str, Any]]:
    """対象日の 4 日前（日本時間）から対象日までに提出された、アクティビスト以外の大量保有報告。"""
    day = dt.date.fromisoformat(date)
    start = dt.datetime.combine(day - dt.timedelta(days=DISCLOSURE_DAYS), dt.time(), JST)
    end = dt.datetime.combine(day + dt.timedelta(days=1), dt.time(), JST)
    names = {p["code"]: p["name"] for p in plans}
    if not names:
        return []
    rows = (
        supabase.table("large_holdings")
        .select("*")
        .in_("code", list(names))
        .eq("is_activist", False)
        .gte("filed_at", start.isoformat())
        .lt("filed_at", end.isoformat())
        .order("filed_at")
        .execute()
        .data
        or []
    )
    out = []
    for r in rows:
        ratio = _percent(r.get("ratio")) or "割合不明"
        prev = _percent(r.get("ratio_prev"))
        detail = f"{r['filer_name']} {ratio}" + (f"、前回 {prev}" if prev else "")
        out.append(
            {
                "type": "disclosure_large_holding",
                "priority": "mid",
                "code": r["code"],
                "title": f"{names[r['code']]}: 大量保有報告（{detail}）",
                "body": None,
                "dedupe_key": f"disclosure_large_holding:{r['doc_id']}",
                "detail": {
                    "doc_id": r["doc_id"],
                    "filer_name": r["filer_name"],
                    "ratio": r.get("ratio"),
                    "ratio_prev": r.get("ratio_prev"),
                    "purpose": r.get("purpose"),
                },
            }
        )
    return out
