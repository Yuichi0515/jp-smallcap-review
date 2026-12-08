"""日次コマンド。取り込み（銘柄、日足、決算）から指標の保存までを 1 回で行う。"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
from collections.abc import Callable
from typing import Any, TypeVar

from jpsc.config import Config
from jpsc.ingest import financials, prices, stocks
from jpsc.jquants import JQuantsClient, JQuantsConfig
from jpsc.metrics.compute import compute_and_save

T = TypeVar("T")

JST = dt.timezone(dt.timedelta(hours=9))
# Free プランは 12 週遅れのデータしか取れない
FREE_PLAN_LAG_DAYS = 84


def default_date(plan: str, now: dt.datetime | None = None) -> str:
    """--date 省略時の対象日。light は日本時間の今日、free は 84 日前。"""
    today = (now or dt.datetime.now(JST)).astimezone(JST).date()
    if plan == "free":
        today -= dt.timedelta(days=FREE_PLAN_LAG_DAYS)
    return today.isoformat()


class StageError(RuntimeError):
    """段階の失敗。stage に失敗した段階の名前を持つ。"""

    def __init__(self, stage: str, cause: Exception) -> None:
        super().__init__(stage)
        self.stage = stage
        self.cause_name = type(cause).__name__


def _run_stage(stage: str, fn: Callable[[], T]) -> T:
    try:
        return fn()
    except Exception as e:  # noqa: BLE001 - 段階名だけを出して止める（例外の中身は出さない）
        raise StageError(stage, e) from None


def compute_all(supabase: Any, metric_date: str) -> int:
    """stocks の全銘柄の指標を計算して保存し、metrics_daily に書いた件数を返す。"""
    saved = 0
    for code in sorted(prices.known_codes(supabase)):
        if compute_and_save(supabase, code, metric_date) is not None:
            saved += 1
    return saved


def run(jq: JQuantsClient, supabase: Any, date: str) -> int:
    """1 日分の日次処理。終了コードを返す。"""
    try:
        days = _run_stage("営業日の確認", lambda: prices.business_days(jq, date, date))
        if date not in days:
            print("休場日のため処理しません")
            return 0
        n_stocks = _run_stage(
            "銘柄一覧の取り込み", lambda: stocks.ingest_stocks(jq, supabase, date)
        )
        codes = _run_stage("銘柄コードの取得", lambda: prices.known_codes(supabase))
        n_prices = _run_stage(
            "日足の取り込み", lambda: prices.ingest_day(jq, supabase, date, codes)
        )
        n_fins = _run_stage(
            "決算の取り込み", lambda: financials.ingest_day(jq, supabase, date, codes)
        )
        n_metrics = _run_stage("指標の計算と保存", lambda: compute_all(supabase, date))
    except StageError as e:
        print(f"{e.stage}に失敗しました（{e.cause_name}）", file=sys.stderr)
        return 1
    print(f"取り込み: 銘柄 {n_stocks} 件、日足 {n_prices} 件、決算 {n_fins} 件")
    print(f"metrics_daily に {n_metrics} 件を書きました")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="日次処理（取り込みと指標の保存）")
    parser.add_argument("--date", help="対象日（YYYY-MM-DD）。省略時はプランに応じた日")
    args = parser.parse_args(argv)
    if args.date:
        dt.date.fromisoformat(args.date)

    from supabase import create_client

    cfg = Config.from_env()
    jq_cfg = JQuantsConfig.from_env()
    date = args.date or default_date(jq_cfg.plan)
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    jq = JQuantsClient(jq_cfg)
    print(f"対象日: {date}（プラン: {jq_cfg.plan}）")
    return run(jq, supabase, date)


if __name__ == "__main__":
    sys.exit(main())
