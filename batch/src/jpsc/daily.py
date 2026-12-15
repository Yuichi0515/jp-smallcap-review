"""日次コマンド。取り込み（銘柄、日足、決算）から指標の保存までを 1 回で行う。"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
import time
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
LIGHT_PUBLISH_HOUR = 17  # light は日本時間 17:00 以降にその日のデータが出る
MAX_PENDING_DAYS = 6  # これ以上たまっていたら自動では追いかけない
CALENDAR_MARGIN_DAYS = 14  # 前営業日を探すためにカレンダーを遡る日数
COMPUTE_ATTEMPTS = 3  # 1 銘柄あたりの試行回数
COMPUTE_RETRY_WAIT_SEC = 2.0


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


class MetricsFailedError(RuntimeError):
    """リトライしても保存できない銘柄があった。"""


def _compute_with_retry(supabase: Any, code: str, metric_date: str) -> bool:
    """1 銘柄を計算して保存する。一時的な通信エラーに備えてリトライし、保存したかを返す。"""
    for attempt in range(1, COMPUTE_ATTEMPTS + 1):
        try:
            return compute_and_save(supabase, code, metric_date) is not None
        except Exception:  # 通信の切断などは再試行する
            if attempt == COMPUTE_ATTEMPTS:
                raise
            time.sleep(COMPUTE_RETRY_WAIT_SEC * attempt)
    return False  # pragma: no cover


def compute_all(supabase: Any, metric_date: str) -> int:
    """stocks の全銘柄の指標を計算して保存し、metrics_daily に書いた件数を返す。

    4,000 銘柄ほどを 20 分以上かけて順に処理するため、1 銘柄の一時的な通信エラー
    （RemoteProtocolError など）で全体を止めない。リトライしても失敗した銘柄は
    飛ばして最後まで処理し、1 件でもあれば最後に MetricsFailedError にする。
    """
    saved = 0
    failed: list[str] = []
    for code in sorted(prices.known_codes(supabase)):
        try:
            if _compute_with_retry(supabase, code, metric_date):
                saved += 1
        except Exception as e:  # noqa: BLE001 - 例外の中身は出さず、型名と銘柄だけ残す
            print(f"{code}: 指標の保存に失敗しました（{type(e).__name__}）", file=sys.stderr)
            failed.append(code)
    if failed:
        raise MetricsFailedError(f"{len(failed)} 銘柄")
    return saved


def latest_available_date(plan: str, now: dt.datetime | None = None) -> str:
    """データが出ている最新の日。light は日本時間 17:00 以降なら今日、それより前なら前日。

    free は今日の 84 日前（休場日かどうかはここでは見ない）。
    """
    jst_now = (now or dt.datetime.now(JST)).astimezone(JST)
    today = jst_now.date()
    if plan == "free":
        return (today - dt.timedelta(days=FREE_PLAN_LAG_DAYS)).isoformat()
    if jst_now.hour < LIGHT_PUBLISH_HOUR:
        today -= dt.timedelta(days=1)
    return today.isoformat()


def latest_metric_date(supabase: Any) -> str | None:
    """metrics_daily の metric_date の最大値。無ければ None。"""
    res = (
        supabase.table("metrics_daily")
        .select("metric_date")
        .order("metric_date", desc=True)
        .limit(1)
        .execute()
    )
    rows = res.data or []
    return rows[0]["metric_date"] if rows else None


def pending_dates(business_days: list[str], last_done: str | None, latest: str) -> list[str]:
    """last_done より後で latest 以下の営業日を古い順に返す。

    last_done が None なら、latest 以下の最後の営業日 1 日だけを返す。
    """
    days = sorted(d for d in business_days if d <= latest)
    if last_done is None:
        return days[-1:]
    return [d for d in days if d > last_done]


def _previous_day(days: list[str], date: str) -> str | None:
    before = [d for d in days if d < date]
    return before[-1] if before else None


def _calendar_start(date: str) -> str:
    return (dt.date.fromisoformat(date) - dt.timedelta(days=CALENDAR_MARGIN_DAYS)).isoformat()


def _process_day(
    jq: JQuantsClient, supabase: Any, date: str, prev_day: str | None, with_stocks: bool
) -> tuple[int, int, int, int]:
    """1 営業日分の処理。(銘柄, 日足, 決算, 指標) の件数を返す。"""
    n_stocks = 0
    if with_stocks:
        n_stocks = _run_stage(
            "銘柄一覧の取り込み", lambda: stocks.ingest_stocks(jq, supabase, date)
        )
    codes = _run_stage("銘柄コードの取得", lambda: prices.known_codes(supabase))
    n_prices = _run_stage("日足の取り込み", lambda: prices.ingest_day(jq, supabase, date, codes))
    n_fins = _run_stage("決算の取り込み", lambda: financials.ingest_day(jq, supabase, date, codes))
    if prev_day:
        # 前営業日 18:00 時点で出ていなかった開示を拾う（upsert なので件数は増えない）
        _run_stage("決算の取り込み", lambda: financials.ingest_day(jq, supabase, prev_day, codes))
    n_metrics = _run_stage("指標の計算と保存", lambda: compute_all(supabase, date))
    return n_stocks, n_prices, n_fins, n_metrics


def _report(counts: tuple[int, int, int, int]) -> None:
    n_stocks, n_prices, n_fins, n_metrics = counts
    print(f"取り込み: 銘柄 {n_stocks} 件、日足 {n_prices} 件、決算 {n_fins} 件")
    print(f"metrics_daily に {n_metrics} 件を書きました")


def run(jq: JQuantsClient, supabase: Any, date: str) -> int:
    """指定した 1 日分の日次処理。終了コードを返す。"""
    try:
        days = _run_stage(
            "営業日の確認", lambda: prices.business_days(jq, _calendar_start(date), date)
        )
        if date not in days:
            print("休場日のため処理しません")
            return 0
        counts = _process_day(jq, supabase, date, _previous_day(days, date), True)
    except StageError as e:
        print(f"{e.stage}に失敗しました（{e.cause_name}）", file=sys.stderr)
        return 1
    _report(counts)
    return 0


def run_pending(jq: JQuantsClient, supabase: Any, plan: str, now: dt.datetime | None = None) -> int:
    """--date 省略時の処理。未処理の営業日を古い順にすべて処理する。終了コードを返す。"""
    try:
        latest = latest_available_date(plan, now)
        last_done = _run_stage("処理済みの日の確認", lambda: latest_metric_date(supabase))
        start = _calendar_start(last_done if last_done and last_done < latest else latest)
        days = _run_stage("営業日の確認", lambda: prices.business_days(jq, start, latest))
        todo = pending_dates(days, last_done, latest)
        if not todo:
            print("処理済みのため処理しません")
            return 0
        if len(todo) >= MAX_PENDING_DAYS:
            print(
                f"取りこぼしが {MAX_PENDING_DAYS} 営業日以上あります（{todo[0]}〜{todo[-1]}）。"
                "docs/runbook.md の「取りこぼしが多い」を見てください",
                file=sys.stderr,
            )
            return 1
        for i, date in enumerate(todo):
            print(f"対象日: {date}")
            counts = _process_day(jq, supabase, date, _previous_day(days, date), i == len(todo) - 1)
            _report(counts)
    except StageError as e:
        print(f"{e.stage}に失敗しました（{e.cause_name}）", file=sys.stderr)
        return 1
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="日次処理（取り込みと指標の保存）")
    parser.add_argument("--date", help="対象日（YYYY-MM-DD）。省略時は未処理の営業日すべて")
    parser.add_argument(
        "--print-latest-metric-date",
        action="store_true",
        help="metrics_daily の最新の metric_date を 1 行で出して終了する",
    )
    args = parser.parse_args(argv)
    if args.date:
        dt.date.fromisoformat(args.date)

    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    if args.print_latest_metric_date:
        print(latest_metric_date(supabase) or "")
        return 0
    jq_cfg = JQuantsConfig.from_env()
    jq = JQuantsClient(jq_cfg)
    if args.date:
        print(f"対象日: {args.date}（プラン: {jq_cfg.plan}）")
        return run(jq, supabase, args.date)
    print(f"プラン: {jq_cfg.plan}")
    return run_pending(jq, supabase, jq_cfg.plan)


if __name__ == "__main__":
    sys.exit(main())
