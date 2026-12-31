"""ある日の指標を計算して metrics_daily に保存する（#14、#15 の関数を呼ぶ）。

終値は対象日の日足、決算は対象日までに開示されたものだけを使う。
日足や決算が足りないときは、計算できない項目を None にして保存し、例外にしない。
"""

from __future__ import annotations

import os
from collections.abc import Sequence
from typing import Any

from jpsc.metrics.disclosure import resolve_latest
from jpsc.metrics.splits import adjust_disclosures, adjust_prices, load_splits
from jpsc.metrics.temperature import avg_turnover_20d, calc_temperature
from jpsc.metrics.valuation import calc_valuation

DEFAULT_MAX_MARKET_CAP = 30_000_000_000  # 300 億円
MAX_MARKET_CAP_ENV = "METRICS_MAX_MARKET_CAP"
PRICE_DAYS = 250  # 52 週レンジと 25 日線のために読む営業日数
FINANCIALS_LIMIT = 100  # 最新の開示と現金の決算を選ぶために読む決算の数
PAGE_SIZE = 1000  # Supabase の REST が 1 回で返す上限


def max_market_cap_from_env(env: dict[str, str] | None = None) -> float:
    """時価総額の上限を環境変数から読む。省略・空・不正な値なら 300 億円。"""
    raw = (os.environ if env is None else env).get(MAX_MARKET_CAP_ENV, "").strip()
    try:
        return float(raw) if raw else DEFAULT_MAX_MARKET_CAP
    except ValueError:
        return DEFAULT_MAX_MARKET_CAP


def fetch_prices(
    supabase: Any,
    code: str,
    metric_date: str,
    days: int = PRICE_DAYS,
    page_size: int = PAGE_SIZE,
) -> list[dict[str, Any]]:
    """対象日までの直近 days 営業日の日足を、ページングして読む（古い順で返す）。"""
    rows: list[dict[str, Any]] = []
    while len(rows) < days:
        size = min(page_size, days - len(rows))
        start = len(rows)
        res = (
            supabase.table("daily_prices")
            .select("trade_date,close,volume,turnover")
            .eq("code", code)
            .lte("trade_date", metric_date)
            .order("trade_date", desc=True)
            .range(start, start + size - 1)
            .execute()
        )
        data = res.data or []
        rows.extend(data)
        if len(data) < size:
            break
    rows.reverse()
    return rows


def fetch_financials(
    supabase: Any, code: str, metric_date: str, splits: Sequence[dict[str, Any]] = ()
) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """対象日までに開示された決算を読み、最新の開示と、FY の新しい 2 つを選んで返す。"""
    res = (
        supabase.table("financial_statements")
        .select("*")
        .eq("code", code)
        .lte("disclosed_date", metric_date)
        .order("disclosed_date", desc=True)
        .limit(FINANCIALS_LIMIT)
    )
    rows = adjust_disclosures(res.execute().data or [], splits, metric_date)
    return resolve_latest(rows, metric_date)


def build_row(
    code: str,
    metric_date: str,
    prices: list[dict[str, Any]],
    latest: dict[str, Any] | None,
    fy: list[dict[str, Any]],
    splits: Sequence[dict[str, Any]] = (),
) -> dict[str, Any]:
    """metrics_daily に保存する 1 行を作る。latest と fy は分割の調整が済んだものを渡す。"""
    prices = adjust_prices(prices, splits, metric_date)
    today = prices[-1] if prices and prices[-1].get("trade_date") == metric_date else None
    close = today.get("close") if today else None

    val = calc_valuation(close, latest, fy)
    temp = calc_temperature([p.get("close") for p in prices], [p.get("volume") for p in prices])
    return {
        "code": code,
        "metric_date": metric_date,
        "market_cap": val["market_cap"],
        "per": val["per"],
        "pbr": val["pbr"],
        "psr": val["psr"],
        "dividend_yield": val["dividend_yield"],
        "payout_ratio": val["payout_ratio"],
        "growth_rate": val["sales_growth"],
        "op_growth": val["op_growth"],
        "net_cash_ultimate": val["nc_ultimate"],
        "net_cash_ratio": val["nc_ratio_ultimate"],
        "kiyohara_level": val["kiyohara_level"],
        "net_cash_as_of": latest.get("net_cash_as_of") if latest else None,
        "flags": val["trap_flags"],
        "avg_turnover_20d": avg_turnover_20d([p.get("turnover") for p in prices]),
        "ma_gap_25d": temp.ma_gap_25d,
        "volume_ratio": temp.volume_ratio,
        "position_52w": temp.position_52w,
        "temperature": temp.temperature,
    }


def compute_and_save(
    supabase: Any,
    code: str,
    metric_date: str,
    max_market_cap: float | None = None,
) -> dict[str, Any] | None:
    """1 銘柄・1 日の指標を計算し、(code, metric_date) で upsert する。

    時価総額が上限以上なら書かずに None を返す。保存したときはその行を返す。
    """
    limit = max_market_cap_from_env() if max_market_cap is None else max_market_cap
    prices = fetch_prices(supabase, code, metric_date)
    splits = load_splits(supabase, code).get(code, [])
    latest, fy = fetch_financials(supabase, code, metric_date, splits)
    row = build_row(code, metric_date, prices, latest, fy, splits)
    if row["market_cap"] is not None and row["market_cap"] >= limit:
        return None
    supabase.table("metrics_daily").upsert(row, on_conflict="code,metric_date").execute()
    return row
