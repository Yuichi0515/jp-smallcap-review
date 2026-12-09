"""日次スクリーニングの入力を集める（保存先のユーザー、条件セット、その日の指標）。

候補の保存とコマンドの入口は別の issue。ここでは Supabase から読むだけで、
読んだ行は rules.screen にそのまま渡せる形にする。
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from jpsc.screening.rules import DEFAULT_PARAMS, _exclusion_reason, merge_params

STRATEGIES = ("kiyohara", "endo")
PAGE_SIZE = 1000  # Supabase の REST が 1 回で返す上限


class UserResolveError(Exception):
    """保存先のユーザーを 1 人に決められないときの例外（人数だけを含む）。"""


def resolve_user_id(supabase: Any) -> str:
    """Supabase Auth のユーザーが 1 人だけのとき、その user_id を返す。"""
    res = supabase.auth.admin.list_users()
    users = res if isinstance(res, list) else getattr(res, "users", None) or []
    if len(users) != 1:
        raise UserResolveError(
            f"保存先のユーザーを決められません（Auth のユーザー数: {len(users)}）"
        )
    return str(users[0].id)


def load_conditions(supabase: Any, user_id: str) -> dict[str, dict[str, Any]]:
    """戦略ごとに有効（is_active）な条件セットを返す。無ければ初期値で version 1 を作る。"""
    out: dict[str, dict[str, Any]] = {}
    for strategy in STRATEGIES:
        res = (
            supabase.table("screening_conditions")
            .select("*")
            .eq("user_id", user_id)
            .eq("strategy", strategy)
            .eq("is_active", True)
            .execute()
        )
        rows = res.data or []
        if rows:
            out[strategy] = rows[0]
            continue
        new = {
            "user_id": user_id,
            "strategy": strategy,
            "version": 1,
            "params": DEFAULT_PARAMS,
            "is_active": True,
        }
        created = supabase.table("screening_conditions").insert(new).execute().data or []
        out[strategy] = created[0] if created else new
    return out


def _fetch_all(make_query: Callable[[], Any], page_size: int = PAGE_SIZE) -> list[dict[str, Any]]:
    """make_query() で作ったクエリを range でページングして全件読む。"""
    rows: list[dict[str, Any]] = []
    while True:
        start = len(rows)
        data = make_query().range(start, start + page_size - 1).execute().data or []
        rows.extend(data)
        if len(data) < page_size:
            return rows


def _count_price_days(supabase: Any, code: str, metric_date: str) -> int:
    res = (
        supabase.table("daily_prices")
        .select("trade_date", count="exact")
        .eq("code", code)
        .lte("trade_date", metric_date)
        .limit(1)
        .execute()
    )
    return int(res.count or 0)


def load_metrics(
    supabase: Any,
    metric_date: str,
    params: dict[str, dict[str, Any]] | None = None,
    page_size: int = PAGE_SIZE,
) -> list[dict[str, Any]]:
    """その日の metrics_daily に market、close、price_days を付けた行を返す。

    price_days は price_days 以外のユニバース条件を満たす銘柄だけ数え、他は 0 にする。
    """
    metrics = _fetch_all(
        lambda: (
            supabase.table("metrics_daily").select("*").eq("metric_date", metric_date).order("code")
        ),
        page_size,
    )
    stocks = _fetch_all(
        lambda: supabase.table("stocks").select("code,market").order("code"), page_size
    )
    prices = _fetch_all(
        lambda: (
            supabase.table("daily_prices")
            .select("code,close")
            .eq("trade_date", metric_date)
            .order("code")
        ),
        page_size,
    )
    market = {s["code"]: s.get("market") for s in stocks}
    close = {p["code"]: p.get("close") for p in prices}
    # 日足の本数の条件だけ外して、残りのユニバース条件を判定する
    universe = {**merge_params(params)["universe"], "min_price_days": 0}

    rows = []
    for m in metrics:
        code = m["code"]
        row = {**m, "market": market.get(code), "close": close.get(code), "price_days": 0}
        if _exclusion_reason(row, universe) is None:
            row["price_days"] = _count_price_days(supabase, code, metric_date)
        rows.append(row)
    return rows
