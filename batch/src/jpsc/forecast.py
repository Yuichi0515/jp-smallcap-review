"""短期見通しの保存と答え合わせ。python -m jpsc.forecast --date YYYY-MM-DD

その日の candidates の銘柄について 1d・5d・20d の見通しを forecasts に保存し、
期日が来た見通しを日足の終値で答え合わせする。
答え合わせ前の見通しと終値は、どちらも今の株数の基準（分割・併合の調整後）でそろえる。計算は jpsc.screening.forecast の関数を使う。
"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
from typing import Any

from jpsc.screening.forecast import DEFAULT_K, HORIZONS, REQUIRED_CLOSES, answer, forecast
from jpsc.screening.run import UserResolveError, _fetch_all, resolve_user_id


def _candidate_codes(supabase: Any, user_id: str, run_date: str) -> list[str]:
    """その日の候補の銘柄コード（戦略をまたいで重複は 1 回）。"""
    rows = _fetch_all(
        lambda: (
            supabase.table("candidates")
            .select("code")
            .eq("user_id", user_id)
            .eq("run_date", run_date)
            .order("code")
        )
    )
    return sorted({r["code"] for r in rows})


def _recent_closes(supabase: Any, code: str, base_date: str) -> list[float]:
    """基準日までの直近 REQUIRED_CLOSES 日の終値（古い順）。終値が無い日は除く。"""
    res = (
        supabase.table("adjusted_prices")
        .select("trade_date,close")
        .eq("code", code)
        .lte("trade_date", base_date)
        .order("trade_date", desc=True)
        .limit(REQUIRED_CLOSES)
        .execute()
    )
    rows = [r for r in (res.data or []) if r.get("close") is not None]
    rows.sort(key=lambda r: r["trade_date"])
    return [float(r["close"]) for r in rows]


def _answered_keys(supabase: Any, user_id: str, base_date: str) -> set[tuple[str, str]]:
    """その基準日で、答え合わせ済みの (code, horizon)。"""
    rows = _fetch_all(
        lambda: (
            supabase.table("forecasts")
            .select("code,horizon,actual_close")
            .eq("user_id", user_id)
            .eq("base_date", base_date)
            .order("code")
        )
    )
    return {(r["code"], r["horizon"]) for r in rows if r.get("actual_close") is not None}


def save_forecasts(supabase: Any, user_id: str, run_date: str, k: float = DEFAULT_K) -> int:
    """見通しを upsert し、作った件数を返す。答え合わせ済みの行は触らない。"""
    base_date = dt.date.fromisoformat(run_date)
    done = _answered_keys(supabase, user_id, run_date)
    rows: list[dict[str, Any]] = []
    for code in _candidate_codes(supabase, user_id, run_date):
        closes = _recent_closes(supabase, code, run_date)
        result = forecast(base_date, closes, k)
        if result is None:
            continue
        for horizon, rng in result.ranges.items():
            if (code, horizon) in done:
                continue
            rows.append(
                {
                    "user_id": user_id,
                    "code": code,
                    "horizon": horizon,
                    "base_date": run_date,
                    "base_close": closes[-1],
                    "range_low": rng.low,
                    "range_high": rng.high,
                    "due_date": rng.due_date.isoformat(),
                    "predicted": {"sigma": result.sigma, "k": k},
                }
            )
    if rows:
        supabase.table("forecasts").upsert(
            rows, on_conflict="user_id,code,horizon,base_date"
        ).execute()
    return len(rows)


def settle_forecasts(supabase: Any, user_id: str) -> dict[str, dict[str, int]]:
    """答え合わせ。時間軸ごとの {"count": 件数, "hit": 的中数} を返す。"""
    stats = {label: {"count": 0, "hit": 0} for label in HORIZONS}
    pending = _fetch_all(
        lambda: (
            supabase.table("forecasts")
            .select("*")
            .eq("user_id", user_id)
            .is_("actual_close", "null")
            .order("code")
        )
    )
    for f in pending:
        h = HORIZONS.get(f["horizon"])
        if h is None or f.get("base_date") is None or f.get("base_close") is None:
            continue
        res = (
            supabase.table("adjusted_prices")
            .select("trade_date,close")
            .eq("code", f["code"])
            .gt("trade_date", f["base_date"])
            .order("trade_date")
            .limit(h)
            .execute()
        )
        days = res.data or []
        if len(days) < h or days[h - 1].get("close") is None:
            continue
        actual_close = float(days[h - 1]["close"])
        verdict, ret = answer(
            float(f["base_close"]), float(f["range_low"]), float(f["range_high"]), actual_close
        )
        (
            supabase.table("forecasts")
            .update(
                {
                    "actual_close": actual_close,
                    "return_pct": ret,
                    "verdict": verdict,
                    "actual": {"close": actual_close, "date": days[h - 1]["trade_date"]},
                }
            )
            .eq("id", f["id"])
            .execute()
        )
        stats[f["horizon"]]["count"] += 1
        stats[f["horizon"]]["hit"] += verdict == "hit"
    return stats


def run(supabase: Any, run_date: str) -> int:
    """見通しの保存と答え合わせ。終了コードを返す。"""
    try:
        user_id = resolve_user_id(supabase)
    except UserResolveError as e:
        print(str(e), file=sys.stderr)
        return 1
    made = save_forecasts(supabase, user_id, run_date)
    stats = settle_forecasts(supabase, user_id)
    print(f"作った見通し: {made} 件")
    for label, s in stats.items():
        print(f"答え合わせ（{label}）: {s['count']} 件、的中 {s['hit']} 件")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="短期見通しの保存と答え合わせ")
    parser.add_argument("--date", required=True, help="基準日（YYYY-MM-DD）")
    args = parser.parse_args(argv)
    dt.date.fromisoformat(args.date)

    from supabase import create_client

    from jpsc.config import Config

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    return run(supabase, args.date)


if __name__ == "__main__":
    sys.exit(main())
