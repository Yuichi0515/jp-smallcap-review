"""過去検証の実行: データを読み、調整用と確認用の期間を別々に計算する。"""

from __future__ import annotations

import bisect
import datetime as dt
from collections import defaultdict
from typing import Any

from jpsc.backtest.engine import run_backtest
from jpsc.ingest.topix import load_topix
from jpsc.screening.rules import _exclusion_reason, merge_params, screen
from jpsc.screening.run import _fetch_all

CLOSE_MARGIN_DAYS = 50  # test_to の 30 営業日後までを含める暦日の余裕
NO_METRICS = "この期間の指標がありません。過去の指標を計算してください"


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


def load_days(supabase: Any, start: str, end: str, params: dict[str, Any]) -> list[tuple]:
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
    # price_days 以外の条件を満たす銘柄だけ本数を数える（load_metrics と同じ考え方）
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
    days = load_days(supabase, start, bt["test_to"], params)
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
