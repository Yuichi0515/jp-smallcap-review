"""日次スクリーニング。Supabase から読んだ行を rules.screen に渡し、候補を candidates に保存する。"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
from collections import Counter
from collections.abc import Callable, Sequence
from typing import Any

from jpsc.screening.rules import (
    _HOT,
    DEFAULT_PARAMS,
    Candidate,
    ScreeningResult,
    _endo_filter,
    _exclusion_reason,
    merge_params,
    screen,
)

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


def _stale_codes(
    supabase: Any, user_id: str, run_date: str, strategy: str, keep: set[str]
) -> list[str]:
    rows = _fetch_all(
        lambda: (
            supabase.table("candidates")
            .select("code")
            .eq("user_id", user_id)
            .eq("run_date", run_date)
            .eq("strategy", strategy)
            .order("code")
        )
    )
    return sorted({r["code"] for r in rows} - keep)


def save_candidates(
    supabase: Any,
    user_id: str,
    run_date: str,
    strategy: str,
    condition_id: str | None,
    candidates: Sequence[Candidate],
) -> None:
    """候補を upsert し、その日・その戦略で今回外れた銘柄の行を消す。"""
    rows = [
        {
            "user_id": user_id,
            "run_date": run_date,
            "code": c.code,
            "strategy": strategy,
            "condition_id": condition_id,
            "score": c.score,
            "rank": i,
            "reasons": c.reasons,
        }
        for i, c in enumerate(candidates, start=1)
    ]
    if rows:
        supabase.table("candidates").upsert(
            rows, on_conflict="user_id,run_date,code,strategy"
        ).execute()
    stale = _stale_codes(supabase, user_id, run_date, strategy, {c.code for c in candidates})
    if stale:
        (
            supabase.table("candidates")
            .delete()
            .eq("user_id", user_id)
            .eq("run_date", run_date)
            .eq("strategy", strategy)
            .in_("code", stale)
            .execute()
        )


def _count_overheated(
    rows: Sequence[dict[str, Any]], result: ScreeningResult, endo_params: dict[str, Any]
) -> int:
    """遠藤流で、過熱だけが理由で外れた件数。"""
    if not endo_params["exclude_overheated"]:
        return 0
    members = set(result.universe)
    relaxed = {**endo_params, "exclude_overheated": False}
    return sum(
        1
        for r in rows
        if r["code"] in members and _endo_filter(r, relaxed) and r.get("temperature") == _HOT
    )


def _merged_rows(
    supabase: Any, rows: Sequence[dict[str, Any]], universe: dict[str, Any], run_date: str
) -> list[dict[str, Any]]:
    """読み済みの行を使い、合流のユニバースに入る銘柄だけ日足の本数と属性を付ける。"""
    from jpsc.screening.merged_attrs import MergedAttrs

    # 日足の本数の条件だけ外して判定し、通った銘柄だけ本数を数える
    relaxed = {**universe, "min_price_days": 0}
    attrs = MergedAttrs(supabase)
    out = []
    for r in rows:
        row = dict(r)
        if _exclusion_reason(row, relaxed) is None:
            if not row.get("price_days"):
                row["price_days"] = _count_price_days(supabase, row["code"], run_date)
            row.update(attrs.attrs(row["code"], run_date))
        else:
            row["price_days"] = 0
        out.append(row)
    return out


def run_merged(supabase: Any, user_id: str, run_date: str, rows: Sequence[dict[str, Any]]) -> None:
    """有効な合流の条件があれば、合流の候補を保存する。条件は作らない。"""
    from jpsc.screening.merged import merge_merged_params, screen_merged

    res = (
        supabase.table("screening_conditions")
        .select("*")
        .eq("user_id", user_id)
        .eq("strategy", "merged")
        .eq("is_active", True)
        .execute()
    )
    found = res.data or []
    if not found:
        print("合流: 有効な条件がないため飛ばします")
        return
    condition = found[0]
    params = condition.get("params") or {}
    universe = merge_merged_params(params)["universe"]
    merged_rows = _merged_rows(supabase, rows, universe, run_date)
    result = screen_merged(merged_rows, params)
    save_candidates(supabase, user_id, run_date, "merged", condition.get("id"), result.merged)
    print(f"候補（merged）: {len(result.merged)} 件")


def run(supabase: Any, run_date: str) -> int:
    """1 日分のスクリーニングを保存する。終了コードを返す。"""
    try:
        user_id = resolve_user_id(supabase)
    except UserResolveError as e:
        print(str(e), file=sys.stderr)
        return 1
    conditions = load_conditions(supabase, user_id)
    kiyohara, endo = conditions["kiyohara"], conditions["endo"]
    params = {
        "universe": (kiyohara.get("params") or {}).get("universe") or {},
        "kiyohara": (kiyohara.get("params") or {}).get("kiyohara") or {},
        "endo": (endo.get("params") or {}).get("endo") or {},
    }
    rows = load_metrics(supabase, run_date, params)
    result = screen(rows, params)
    save_candidates(supabase, user_id, run_date, "kiyohara", kiyohara.get("id"), result.kiyohara)
    save_candidates(supabase, user_id, run_date, "endo", endo.get("id"), result.endo)

    print(f"ユニバース: {len(result.universe)} 件")
    for reason, n in sorted(Counter(result.excluded.values()).items()):
        print(f"除外（{reason}）: {n} 件")
    print(f"候補（kiyohara）: {len(result.kiyohara)} 件")
    print(f"候補（endo）: {len(result.endo)} 件")
    overheated = _count_overheated(rows, result, merge_params(params)["endo"])
    print(f"遠藤流で過熱のため外れた: {overheated} 件")
    try:
        run_merged(supabase, user_id, run_date, rows)
    except Exception as e:  # noqa: BLE001  合流の失敗で清原流と遠藤流の結果を巻き込まない
        print(f"合流: 失敗しました（{type(e).__name__}）", file=sys.stderr)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="日次スクリーニング（候補を candidates に保存）")
    parser.add_argument("--date", required=True, help="対象日（YYYY-MM-DD）")
    args = parser.parse_args(argv)
    dt.date.fromisoformat(args.date)

    from supabase import create_client

    from jpsc.config import Config

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    return run(supabase, args.date)
