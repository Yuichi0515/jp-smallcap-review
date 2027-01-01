"""日次の通知。Supabase から読んだ行を rules.judge に渡し、結果を notifications に保存する。"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import sys
from typing import Any

from jpsc.daily import default_date
from jpsc.notify.rules import judge, merge_rules
from jpsc.screening.run import STRATEGIES, UserResolveError, resolve_user_id

WATCHING = ("holding", "planned")
NAME_CHUNK = 200
REVIEW_BODY = (
    "振り返りの画面で文章をコピーして Claude に貼り、答えを貼り戻してください。"
    "保有と仮説を、今の事実と比べてもらえます。"
)
MAX_GAP_DAYS = 14  # 休みの間の振り返りの日を探す、さかのぼりの上限
VOLUME_DAYS = 21  # 直近 21 営業日（その日を含む）


def load_rules(supabase: Any, user_id: str) -> dict[str, dict[str, Any]]:
    """notification_rules の行を {種類: 設定} にする。行が無い種類は judge が初期値を使う。"""
    rows = (
        supabase.table("notification_rules").select("*").eq("user_id", user_id).execute().data or []
    )
    return {
        r["type"]: {"enabled": r["enabled"], "priority": r["priority"], **(r.get("params") or {})}
        for r in rows
    }


def load_plans(supabase: Any, user_id: str, date: str) -> list[dict[str, Any]]:
    """保有・監視の計画に、銘柄名とその日の終値を付ける。終値が無い銘柄は外す。"""
    rows = (
        supabase.table("plans")
        .select("*")
        .eq("user_id", user_id)
        .in_("status", list(WATCHING))
        .execute()
        .data
        or []
    )
    plans = []
    for r in rows:
        code = r["code"]
        price = (
            supabase.table("adjusted_prices")
            .select("close")
            .eq("code", code)
            .eq("trade_date", date)
            .execute()
            .data
            or []
        )
        if not price or price[0].get("close") is None:
            continue
        if r["status"] == "holding" and r.get("entry_price") is None:
            continue  # 損切りラインを決められない
        stock = supabase.table("stocks").select("name").eq("code", code).execute().data or []
        name = stock[0]["name"] if stock else code
        plans.append({**r, "name": name, "close": price[0]["close"]})
    return plans


def load_volumes(supabase: Any, codes: list[str], date: str) -> dict[str, list[float]]:
    """直近 21 営業日分の出来高を古い順に返す。"""
    out: dict[str, list[float]] = {}
    for code in codes:
        rows = (
            supabase.table("adjusted_prices")
            .select("trade_date,volume")
            .eq("code", code)
            .lte("trade_date", date)
            .order("trade_date", desc=True)
            .limit(VOLUME_DAYS)
            .execute()
            .data
            or []
        )
        out[code] = [r["volume"] for r in reversed(rows) if r.get("volume") is not None]
    return out


def _metric(supabase: Any, code: str) -> Any:
    return supabase.table("metrics_daily").select("kiyohara_level").eq("code", code)


def load_kiyohara_levels(supabase: Any, codes: list[str], date: str) -> dict[str, list[str | None]]:
    """[前の判定, その日の判定]。前はその日より前でいちばん新しいもの。"""
    out: dict[str, list[str | None]] = {}
    for code in codes:
        today = _metric(supabase, code).eq("metric_date", date).execute().data or []
        before = _metric(supabase, code).lt("metric_date", date)
        prev = before.order("metric_date", desc=True).limit(1).execute().data or []
        out[code] = [
            prev[0].get("kiyohara_level") if prev else None,
            today[0].get("kiyohara_level") if today else None,
        ]
    return out


def _codes_on(supabase: Any, user_id: str, run_date: str) -> dict[str, list[str]]:
    rows = (
        supabase.table("candidates")
        .select("code,strategy")
        .eq("user_id", user_id)
        .eq("run_date", run_date)
        .order("code")
        .execute()
        .data
        or []
    )
    return {s: [r["code"] for r in rows if r["strategy"] == s] for s in STRATEGIES}


def load_candidates(supabase: Any, user_id: str, date: str) -> dict[str, Any]:
    """その日と、その日より前でいちばん新しい run_date の候補。前が無ければ previous は None。"""
    prev = previous_run_date(supabase, user_id, date)
    previous = _codes_on(supabase, user_id, prev) if prev else None
    return {"today": _codes_on(supabase, user_id, date), "previous": previous}


def load_names(supabase: Any, codes: list[str]) -> dict[str, str]:
    """銘柄コードから会社名を引く。候補が多い日でも読み切れるよう、コードを分けて読む。"""
    out: dict[str, str] = {}
    for i in range(0, len(codes), NAME_CHUNK):
        rows = (
            supabase.table("stocks")
            .select("code,name")
            .in_("code", codes[i : i + NAME_CHUNK])
            .execute()
            .data
            or []
        )
        out.update({r["code"]: r["name"] for r in rows if r.get("name")})
    return out


def previous_run_date(supabase: Any, user_id: str, date: str) -> str | None:
    """その日より前で、いちばん新しい候補の実行日。"""
    rows = (
        supabase.table("candidates")
        .select("run_date")
        .eq("user_id", user_id)
        .lt("run_date", date)
        .order("run_date", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    return rows[0]["run_date"] if rows else None


def with_review_request(
    items: list[dict[str, Any]], date: str, previous: str | None, rules: dict[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    """振り返りの通知に、Claude に頼む手順を書く。

    前の実行日との間（祝日など）に振り返りの日があれば、この日に 1 件だけ出す。
    dedupe_key は元の日のままなので、同じ振り返りを 2 回は出さない。
    """
    out = [{**n, "body": REVIEW_BODY} if n["type"] == "review_due" else n for n in items]
    if previous is None or any(n["type"] == "review_due" for n in items):
        return out
    day = dt.date.fromisoformat(date)
    first = max(dt.date.fromisoformat(previous), day - dt.timedelta(days=MAX_GAP_DAYS))
    while (day := day - dt.timedelta(days=1)) > first:
        for n in judge(day, rules, [], {}, {}, None):
            if n["type"] == "review_due":
                return [*out, {**n, "body": REVIEW_BODY}]
    return out


def proposal_request(
    supabase: Any, user_id: str, date: str, previous: str | None, rules: dict[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    """月の最初の実行日に、2 か月前の候補の成績から条件を見直す依頼を 1 件作る。

    成績は候補日の 20 営業日後の株価で出すため、前の月ではまだそろわない。
    2 か月前の候補が無ければ作らない。設定は review_due と共通で、proposal が false なら作らない。
    """
    cfg = merge_rules(rules)["review_due"]
    if not cfg["enabled"] or cfg.get("proposal") is False:
        return []
    if previous is None or previous[:7] == date[:7]:
        return []
    last_month_start = (dt.date.fromisoformat(date).replace(day=1) - dt.timedelta(days=1)).replace(
        day=1
    )
    month = (last_month_start - dt.timedelta(days=1)).isoformat()[:7]
    latest = previous_run_date(supabase, user_id, last_month_start.isoformat())
    if latest is None or latest[:7] != month:
        return []
    return [
        {
            "type": "proposal_due",
            "code": None,
            "priority": cfg["priority"],
            "title": "月次の改善提案の日",
            "body": f"改善提案の画面で {int(month[5:])} 月の集計をコピーして Claude に貼り、"
            "候補を選ぶ条件の改善案をもらってください。",
            "detail": {"month": month},
            "dedupe_key": f"proposal_due:{month}",
        }
    ]


def save_notifications(supabase: Any, user_id: str, date: str, items: list[dict[str, Any]]) -> int:
    """同じ dedupe_key が既にあれば何もせず、新しく保存した件数を返す。"""
    if not items:
        return 0
    rows = [{**n, "user_id": user_id, "notify_date": date} for n in items]
    res = (
        supabase.table("notifications")
        .upsert(rows, on_conflict="user_id,dedupe_key", ignore_duplicates=True)
        .execute()
    )
    return len(res.data or [])


def run(supabase: Any, date: str) -> int:
    """1 日分の通知を判定して保存する。終了コードを返す。"""
    try:
        user_id = resolve_user_id(supabase)
    except UserResolveError as e:
        print(str(e), file=sys.stderr)
        return 1
    rules = load_rules(supabase, user_id)
    plans = load_plans(supabase, user_id, date)
    codes = [p["code"] for p in plans]
    candidates = load_candidates(supabase, user_id, date)
    cand_codes = sorted({c for s in STRATEGIES for c in candidates["today"].get(s, [])})
    if cand_codes:
        candidates = {**candidates, "names": load_names(supabase, cand_codes)}
    items = judge(
        date,
        rules,
        plans,
        load_volumes(supabase, codes, date),
        load_kiyohara_levels(supabase, codes, date),
        candidates,
    )
    previous = previous_run_date(supabase, user_id, date)
    items = with_review_request(items, date, previous, rules)
    items += proposal_request(supabase, user_id, date, previous, rules)
    created = save_notifications(supabase, user_id, date, items)
    print(f"通知を {created} 件作りました")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="日次の通知（判定して notifications に保存）")
    parser.add_argument("--date", help="対象日（YYYY-MM-DD）。省くと日次バッチと同じ日")
    args = parser.parse_args(argv)
    date = args.date or default_date(os.environ.get("JQUANTS_PLAN") or "free")
    dt.date.fromisoformat(date)

    from supabase import create_client

    from jpsc.config import Config

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    return run(supabase, date)
