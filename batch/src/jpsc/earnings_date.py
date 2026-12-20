"""決算発表予定の通知。対象日の次の営業日に決算発表を予定する、監視・保有の銘柄を通知する。

J-Quants V2 の /fins/earnings-date を、次の営業日の 1 日分だけ呼ぶ。
"""

from __future__ import annotations

import datetime as dt
from typing import Any

from jpsc.ingest.prices import business_days
from jpsc.jquants import JQuantsClient

WEEKDAYS = "月火水木金土日"
# 次の営業日を探す期間（連休を越えられるよう余裕を持たせる）
LOOKAHEAD_DAYS = 14


def next_business_day(jq: JQuantsClient, date: str) -> str | None:
    """対象日の次の営業日。見つからなければ None。"""
    day = dt.date.fromisoformat(date)
    start = (day + dt.timedelta(days=1)).isoformat()
    end = (day + dt.timedelta(days=LOOKAHEAD_DAYS)).isoformat()
    days = business_days(jq, start, end)
    return days[0] if days else None


def earnings_date_notifications(
    jq: JQuantsClient, supabase: Any, plans: list[dict[str, Any]], date: str
) -> list[dict[str, Any]]:
    """次の営業日に決算発表を予定する、監視・保有の銘柄の通知。"""
    names = {p["code"]: p["name"] for p in plans}
    if not names:
        return []
    scheduled = next_business_day(jq, date)
    if scheduled is None:
        return []
    out = []
    for r in jq.get("/fins/earnings-date", {"scheduled_date": scheduled}):
        code = r.get("Code")
        if code not in names:
            continue
        sch = str(r.get("SchDate") or scheduled)
        d = dt.date.fromisoformat(sch)
        quarter = r.get("FQName")
        suffix = f"（{quarter}）" if quarter else ""
        day_text = f"{d.month}/{d.day}（{WEEKDAYS[d.weekday()]}）"
        out.append(
            {
                "type": "earnings_date",
                "priority": "mid",
                "code": code,
                "title": f"{names[code]}: {day_text}に決算発表予定{suffix}",
                "body": None,
                "dedupe_key": f"earnings_date:{code}:{sch}",
                "detail": {"sch_date": sch, "fq_name": quarter},
            }
        )
    return out
