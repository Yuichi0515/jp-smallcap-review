"""カタリスト検知の通知。監視・保有の銘柄に、アクティビストの大量保有報告や清原流の判定変化があれば通知する。

日次処理とは別のコマンド（python -m jpsc.catalyst --date YYYY-MM-DD）。EDINET の取り込みのあとに動かす。
notification_rules の設定（オン・オフと優先度）を反映する。設定が無い種類は有効として扱う。
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import sys
from typing import Any

from jpsc.buy_timing import buy_timing_notifications, cancel_expired_steps
from jpsc.disclosure import earnings_update_notifications, large_holding_notifications
from jpsc.earnings_date import earnings_date_notifications
from jpsc.edinet_metrics import KIYOHARA_REALISTIC_05X
from jpsc.hypothesis_break import hypothesis_break_notifications
from jpsc.hypothesis_check import (
    hypothesis_check_notifications,
    hypothesis_check_rows,
    save_hypothesis_checks,
    stock_names,
)
from jpsc.jquants import JQuantsClient, JQuantsConfig, JQuantsConfigError
from jpsc.metrics.splits import load_splits, split_factor
from jpsc.notify import send
from jpsc.notify.run import load_plans, load_rules, save_notifications
from jpsc.screening.run import UserResolveError, resolve_user_id

JST = dt.timezone(dt.timedelta(hours=9))
ACTIVIST_DAYS = 4  # 対象日の 4 日前から対象日まで


def latest_metric_date(supabase: Any) -> str | None:
    """metrics_edinet_daily でいちばん新しい日。無ければ None。"""
    rows = (
        supabase.table("metrics_edinet_daily")
        .select("metric_date")
        .order("metric_date", desc=True)
        .limit(1)
        .execute()
        .data
        or []
    )
    return str(rows[0]["metric_date"]) if rows else None


def _percent(ratio: Any) -> str | None:
    if ratio is None:
        return None
    return f"{round(float(ratio) * 100, 2):g}%"


def activist_notifications(
    supabase: Any, plans: list[dict[str, Any]], date: str
) -> list[dict[str, Any]]:
    """対象日の 4 日前（日本時間）から対象日までに提出された、アクティビストの大量保有報告。"""
    day = dt.date.fromisoformat(date)
    start = dt.datetime.combine(day - dt.timedelta(days=ACTIVIST_DAYS), dt.time(), JST)
    end = dt.datetime.combine(day + dt.timedelta(days=1), dt.time(), JST)
    names = {p["code"]: p["name"] for p in plans}
    if not names:
        return []
    rows = (
        supabase.table("large_holdings")
        .select("*")
        .in_("code", list(names))
        .eq("is_activist", True)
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
        lines = [
            f"前回の割合: {prev}" if prev else None,
            f"保有目的: {r['purpose']}" if r.get("purpose") else None,
        ]
        name = names[r["code"]]
        out.append(
            {
                "type": "catalyst_activist",
                "priority": "high",
                "code": r["code"],
                "title": f"{name}: {r['filer_name']} が大量保有報告（{ratio}）",
                "body": "\n".join(x for x in lines if x) or None,
                "dedupe_key": f"catalyst_activist:{r['doc_id']}",
                "detail": {"doc_id": r["doc_id"], "ratio": r.get("ratio")},
            }
        )
    return out


TOB_DOC_TITLES = {
    "240": "{filer}が公開買付届出書を提出",
    "290": "意見表明報告書を提出",
}


def tob_notifications(
    supabase: Any, plans: list[dict[str, Any]], date: str
) -> list[dict[str, Any]]:
    """対象日の 4 日前（日本時間）から対象日までに提出された、公開買付届出書（240）と意見表明報告書（290）。"""
    day = dt.date.fromisoformat(date)
    start = dt.datetime.combine(day - dt.timedelta(days=ACTIVIST_DAYS), dt.time(), JST)
    end = dt.datetime.combine(day + dt.timedelta(days=1), dt.time(), JST)
    names = {p["code"]: p["name"] for p in plans}
    if not names:
        return []
    rows = (
        supabase.table("edinet_documents")
        .select("*")
        .in_("code", list(names))
        .in_("doc_type_code", list(TOB_DOC_TITLES))
        .gte("submitted_at", start.isoformat())
        .lt("submitted_at", end.isoformat())
        .order("submitted_at")
        .execute()
        .data
        or []
    )
    out = []
    for r in rows:
        text = TOB_DOC_TITLES[r["doc_type_code"]].format(filer=r.get("filer_name") or "提出者不明")
        out.append(
            {
                "type": "catalyst_tob",
                "priority": "high",
                "code": r["code"],
                "title": f"{names[r['code']]}: {text}",
                "body": None,
                "dedupe_key": f"catalyst_tob:{r['doc_id']}",
                "detail": {"doc_id": r["doc_id"], "doc_type_code": r["doc_type_code"]},
            }
        )
    return out


def _forecast_dividend(row: dict[str, Any]) -> float | None:
    """開示の「年間の予想配当」。FY は raw の NxFDivAnn（来期予想）、それ以外は forecast_dividend_annual。"""
    if row.get("period_type") == "FY":
        value = (row.get("raw") or {}).get("NxFDivAnn")
    else:
        value = row.get("forecast_dividend_annual")
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def dividend_notifications(
    supabase: Any, plans: list[dict[str, Any]], date: str
) -> list[dict[str, Any]]:
    """対象日の 4 日前から対象日までの開示で、年間の予想配当が前回の開示より増えた銘柄（増配予想）。

    2 つの開示の間に権利落ちした株式分割・併合があれば、前の配当を後の基準に直して比べる。
    """
    start = (dt.date.fromisoformat(date) - dt.timedelta(days=ACTIVIST_DAYS)).isoformat()
    out = []
    for p in plans:
        code = p["code"]
        rows = (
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
        for r in rows:
            by_date.setdefault(str(r["disclosed_date"]), r)
        dates = sorted(by_date, reverse=True)
        splits = load_splits(supabase, code).get(code, [])
        for i, d in enumerate(dates[:-1]):
            if d < start:
                break
            now = _forecast_dividend(by_date[d])
            before = _forecast_dividend(by_date[dates[i + 1]])
            if before is not None:
                before = round(before * split_factor(splits, dates[i + 1], d), 2)
            if now is None or before is None or now <= before:
                continue
            out.append(
                {
                    "type": "catalyst_dividend",
                    "priority": "high",
                    "code": code,
                    "title": f"{p['name']}: 増配予想（年 {before:g} 円 → {now:g} 円）",
                    "body": None,
                    "dedupe_key": f"catalyst_dividend:{code}:{d}",
                    "detail": {"disclosed_date": d, "before": before, "now": now},
                }
            )
    return out


def _level_rows(supabase: Any, code: str) -> Any:
    return supabase.table("metrics_edinet_daily").select("kiyohara_level").eq("code", code)


def kiyohara_notifications(
    supabase: Any, plans: list[dict[str, Any]], date: str
) -> list[dict[str, Any]]:
    """清原流の判定が、現実的な 0.5 倍超えに入った・外れた銘柄。その日の行が無ければ判定しない。"""
    out = []
    for p in plans:
        code = p["code"]
        today = _level_rows(supabase, code).eq("metric_date", date).execute().data or []
        if not today:
            continue
        before = _level_rows(supabase, code).lt("metric_date", date)
        prev = before.order("metric_date", desc=True).limit(1).execute().data or []
        was = bool(prev) and prev[0].get("kiyohara_level") == KIYOHARA_REALISTIC_05X
        now = today[0].get("kiyohara_level") == KIYOHARA_REALISTIC_05X
        if was == now:
            continue
        text = "入りました" if now else "外れました"
        out.append(
            {
                "type": "catalyst_kiyohara_realistic",
                "priority": "mid",
                "code": code,
                "title": f"{p['name']}: 清原流の判定が現実的な 0.5 倍超えに{text}",
                "body": None,
                "dedupe_key": f"catalyst_kiyohara_realistic:{code}:{date}",
                "detail": {"entered": now},
            }
        )
    return out


def apply_rules(
    items: list[dict[str, Any]], rules: dict[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    """ユーザーの通知設定を反映する。enabled が false の種類は外し、優先度は設定の priority にする。

    設定の行が無い種類は、いまと同じ（オン、優先度は items の既定）。
    """
    out = []
    for item in items:
        rule = rules.get(item["type"])
        if rule is None:
            out.append(item)
            continue
        if not rule.get("enabled", True):
            continue
        out.append({**item, "priority": rule.get("priority") or item["priority"]})
    return out


def safe_earnings_notifications(
    jq: JQuantsClient | None, supabase: Any, plans: list[dict[str, Any]], date: str
) -> list[dict[str, Any]]:
    """決算発表予定の通知。キーが無い・J-Quants がエラーのときは理由を 1 行出して空にする。"""
    try:
        client = jq or JQuantsClient(JQuantsConfig.from_env())
        return earnings_date_notifications(client, supabase, plans, date)
    except JQuantsConfigError as e:
        print(f"決算発表予定の通知を飛ばします: {e}")
    except Exception as e:  # noqa: BLE001 - 4xx・5xx などで、ほかの通知を止めない
        # 例外の文面は鍵を伏せてあるが、念のため種類と文面の先頭だけにする
        print(f"決算発表予定の通知を飛ばします: {type(e).__name__}: {str(e)[:200]}")
    return []


def run(
    supabase: Any, date: str, service_account_json: str, jq: JQuantsClient | None = None
) -> int:
    """通知を判定して保存し、その日の未送信の通知を送る。終了コードを返す。"""
    try:
        user_id = resolve_user_id(supabase)
    except UserResolveError as e:
        print(str(e), file=sys.stderr)
        return 1
    plans = load_plans(supabase, user_id, date)
    rules = load_rules(supabase, user_id)
    # 記録は通知設定に関わらず保存する。通知だけ設定を反映する
    check_rows = hypothesis_check_rows(supabase, user_id, date)
    save_hypothesis_checks(supabase, user_id, check_rows)
    cancel_expired_steps(supabase, user_id, date)
    items = buy_timing_notifications(supabase, user_id, plans, date) + apply_rules(
        activist_notifications(supabase, plans, date)
        + kiyohara_notifications(supabase, plans, date)
        + tob_notifications(supabase, plans, date)
        + dividend_notifications(supabase, plans, date)
        + safe_earnings_notifications(jq, supabase, plans, date)
        + hypothesis_break_notifications(supabase, user_id, date)
        + earnings_update_notifications(supabase, plans, date)
        + large_holding_notifications(supabase, plans, date)
        + hypothesis_check_notifications(check_rows, stock_names(supabase, check_rows)),
        rules,
    )
    created = save_notifications(supabase, user_id, date, items)
    print(f"通知を {created} 件作りました")
    return send.run(supabase, date, service_account_json)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="アクティビストの参入と清原流の判定変化を通知")
    parser.add_argument(
        "--date", help="対象日（YYYY-MM-DD）。省くと metrics_edinet_daily の最新の日"
    )
    args = parser.parse_args(argv)

    from supabase import create_client

    from jpsc.config import Config

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    date = args.date or latest_metric_date(supabase)
    if not date:
        print("metrics_edinet_daily に行が無いため、何もしません")
        return 0
    dt.date.fromisoformat(date)
    return run(supabase, date, os.environ.get("FIREBASE_SERVICE_ACCOUNT", ""))


if __name__ == "__main__":
    sys.exit(main())
