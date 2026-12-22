"""過去検証の依頼（backtests の requested）を実行し、結果を保存して通知する。"""

from __future__ import annotations

import bisect
import datetime as dt
import os
import sys
from collections import defaultdict
from typing import Any

from jpsc.backtest.engine import run_backtest
from jpsc.catalyst import apply_rules
from jpsc.ingest.topix import load_topix
from jpsc.notify import send
from jpsc.notify.run import load_rules, save_notifications
from jpsc.screening.rules import _exclusion_reason, merge_params, screen
from jpsc.screening.run import _fetch_all

MAX_PER_RUN = 3
CLOSE_MARGIN_DAYS = 50  # test_to の 30 営業日後までを含める暦日の余裕
NO_METRICS = "この期間の指標がありません。過去の指標を計算してください"
STRATEGY_NAMES = {"kiyohara": "清原流", "endo": "遠藤流"}
HORIZON = 20
JST = dt.timezone(dt.timedelta(hours=9))


class NoMetricsError(Exception):
    """期間に metrics_daily の行が 1 日も無い。"""


class _PriceDays:
    """銘柄ごとの日足の日付を 1 回だけ読み、その日までの本数を返す。"""

    def __init__(self, supabase: Any, end: str):
        self.supabase, self.end = supabase, end
        self._dates: dict[str, list[str]] = {}

    def count(self, code: str, date: str) -> int:
        if code not in self._dates:
            rows = _fetch_all(
                lambda: (
                    self.supabase.table("daily_prices")
                    .select("trade_date")
                    .eq("code", code)
                    .lte("trade_date", self.end)
                    .order("trade_date")
                )
            )
            self._dates[code] = [r["trade_date"] for r in rows]
        return bisect.bisect_right(self._dates[code], date)


def load_days(supabase: Any, params: dict[str, Any], start: str, end: str) -> list[tuple]:
    """start〜end の営業日ごとに、market、close、price_days を付けた行を古い順に返す。"""
    metrics = _fetch_all(
        lambda: (
            supabase.table("metrics_daily")
            .select("*")
            .gte("metric_date", start)
            .lte("metric_date", end)
            .order("metric_date")
            .order("code")
        )
    )
    by_date: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for m in metrics:
        by_date[m["metric_date"]].append(m)
    if not by_date:
        return []
    stocks = _fetch_all(lambda: supabase.table("stocks").select("code,market").order("code"))
    market = {s["code"]: s.get("market") for s in stocks}
    prices = _fetch_all(
        lambda: (
            supabase.table("daily_prices")
            .select("trade_date,code,close")
            .gte("trade_date", min(by_date))
            .lte("trade_date", max(by_date))
            .order("trade_date")
            .order("code")
        )
    )
    close = {(p["trade_date"], p["code"]): p.get("close") for p in prices}
    universe = {**merge_params(params)["universe"], "min_price_days": 0}
    counter = _PriceDays(supabase, max(by_date))
    days = []
    for date in sorted(by_date):
        rows = []
        for m in by_date[date]:
            code = m["code"]
            row = {
                **m,
                "market": market.get(code),
                "close": close.get((date, code)),
                "price_days": 0,
            }
            if _exclusion_reason(row, universe) is None:
                row["price_days"] = counter.count(code, date)
            rows.append(row)
        days.append((date, rows))
    return days


def load_closes(
    supabase: Any, codes: set[str], start: str, end: str
) -> dict[str, dict[str, float]]:
    """候補になった銘柄の {code: {営業日: 終値}}。"""
    out: dict[str, dict[str, float]] = {}
    for code in sorted(codes):
        rows = _fetch_all(
            lambda code=code: (
                supabase.table("daily_prices")
                .select("trade_date,close")
                .eq("code", code)
                .gte("trade_date", start)
                .lte("trade_date", end)
                .order("trade_date")
            )
        )
        out[code] = {r["trade_date"]: float(r["close"]) for r in rows if r.get("close") is not None}
    return out


def execute(supabase: Any, bt: dict[str, Any]) -> dict[str, Any]:
    """1 件の依頼を計算し、train と test の結果を返す。"""
    params = bt.get("params") or {}
    strategy = bt["strategy"]
    start = min(bt["train_from"], bt["test_from"])
    days = load_days(supabase, params, start, bt["test_to"])
    train = [d for d in days if bt["train_from"] <= d[0] <= bt["train_to"]]
    test = [d for d in days if bt["test_from"] <= d[0] <= bt["test_to"]]
    if not train or not test:
        raise NoMetricsError(NO_METRICS)
    codes = {c.code for _, rows in days for c in getattr(screen(rows, params), strategy)}
    end = (dt.date.fromisoformat(bt["test_to"]) + dt.timedelta(days=CLOSE_MARGIN_DAYS)).isoformat()
    closes = load_closes(supabase, codes, start, end)
    topix = load_topix(supabase, start, end)
    return {
        "train": run_backtest(train, params, strategy, closes, topix),
        "test": run_backtest(test, params, strategy, closes, topix),
    }


def _version(supabase: Any, condition_id: str | None) -> int | None:
    if not condition_id:
        return None
    rows = (
        supabase.table("screening_conditions")
        .select("version")
        .eq("id", condition_id)
        .execute()
        .data
        or []
    )
    return rows[0]["version"] if rows else None


def _test_return(results: dict[str, Any] | None) -> float | None:
    horizons = ((results or {}).get("test") or {}).get("horizons") or {}
    h = horizons.get(HORIZON) or horizons.get(str(HORIZON)) or {}
    return h.get("avg_return")


def build_notification(
    bt: dict[str, Any], version: int | None, results: dict[str, Any] | None
) -> dict[str, Any]:
    name = STRATEGY_NAMES.get(bt["strategy"], bt["strategy"])
    label = f"{name} v{version}" if version is not None else name
    if results is None:
        title = f"過去検証が失敗しました（{label}）"
    else:
        ret = _test_return(results)
        shown = f"{ret * 100:+.1f}%" if ret is not None else "候補なし"
        title = f"過去検証が終わりました（{label}、確認用 {HORIZON} 日 {shown}）"
    return {
        "type": "backtest_done",
        "code": None,
        "priority": "low",
        "title": title,
        "body": None,
        "detail": {"backtest_id": bt["id"]},
        "dedupe_key": f"backtest_done:{bt['id']}",
    }


def _notify(supabase: Any, bt: dict[str, Any], results: dict[str, Any] | None, date: str) -> int:
    item = build_notification(bt, _version(supabase, bt.get("condition_id")), results)
    items = apply_rules([item], load_rules(supabase, bt["user_id"]))
    return save_notifications(supabase, bt["user_id"], date, items)


def process(supabase: Any, bt: dict[str, Any], date: str) -> tuple[bool, int]:
    """1 件を実行して保存する。(成功したか, 作った通知の数) を返す。"""
    supabase.table("backtests").update({"status": "running"}).eq("id", bt["id"]).execute()
    results: dict[str, Any] | None = None
    finished_at = dt.datetime.now(dt.UTC).isoformat()
    try:
        results = execute(supabase, bt)
        update = {"status": "done", "results": results, "error": None, "finished_at": finished_at}
    except Exception as e:  # noqa: BLE001 失敗は記録して次の依頼へ
        error = str(e) if isinstance(e, NoMetricsError) else f"{type(e).__name__}: {str(e)[:200]}"
        update = {"status": "failed", "error": error, "finished_at": finished_at}
    supabase.table("backtests").update(update).eq("id", bt["id"]).execute()
    try:
        created = _notify(supabase, bt, results, date)
    except Exception as e:  # noqa: BLE001 通知の失敗で結果は消さない
        print(f"通知を作れませんでした: {type(e).__name__}", file=sys.stderr)
        return False, 0
    return update["status"] == "done", created


def run(supabase: Any, service_account_json: str = "", today: str | None = None) -> int:
    """requested の依頼を古い順に最大 3 件処理する。失敗が 1 件でもあれば 1。"""
    date = today or dt.datetime.now(JST).date().isoformat()
    pending = (
        supabase.table("backtests")
        .select("*")
        .eq("status", "requested")
        .order("requested_at")
        .limit(MAX_PER_RUN)
        .execute()
        .data
        or []
    )
    failed = False
    notified = 0
    for bt in pending:
        ok, created = process(supabase, bt, date)
        failed = failed or not ok
        notified += created
        print(f"過去検証 {bt['id']}: {'完了' if ok else '失敗'}")
    if notified:
        send.run(supabase, date, service_account_json)
    print(f"処理した依頼: {len(pending)} 件")
    return 1 if failed else 0


def main(argv: list[str] | None = None) -> int:
    from supabase import create_client

    from jpsc.config import Config

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    return run(supabase, os.environ.get("FIREBASE_SERVICE_ACCOUNT", ""))
