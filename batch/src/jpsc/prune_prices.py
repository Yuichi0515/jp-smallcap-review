"""古い日足（daily_prices）を消して、Supabase の無料プランの容量に収めるコマンド。

当月の月初から KEEP_MONTHS か月さかのぼった月初より新しい行（当月の分 + 13 か月分）を残し、
それより古い行を 1 営業日ずつ消す。1 回に消す量を小さくして、WAL と API の時間切れを避ける。

13 か月あれば、指標の計算に使う直近 PRICE_DAYS 営業日（52 週レンジと 25 日線）がそろう。
ただし、消したあとは「残した最古の日 + PRICE_DAYS 営業日」より前の指標を計算し直せない。

消した分の場所は自動の vacuum で再利用される。データベースの大きさの数字を下げるには、
最初の 1 回だけ `vacuum full daily_prices;` が要る（docs/runbook.md）。
"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
import time
from typing import Any

from jpsc.config import Config
from jpsc.metrics.compute import PRICE_DAYS

KEEP_MONTHS = 13
MIN_KEEP_MONTHS = 13  # これより短いと PRICE_DAYS 営業日がそろわない
DAY_WAIT_SEC = 0.5
JST = dt.timezone(dt.timedelta(hours=9))


def cutoff_date(today: dt.date, keep_months: int = KEEP_MONTHS) -> dt.date:
    """この日より前の日足を消す。today の月初から keep_months か月さかのぼった月初。"""
    if keep_months < MIN_KEEP_MONTHS:
        raise ValueError(
            f"残す月数は {MIN_KEEP_MONTHS} 以上にしてください（{PRICE_DAYS} 営業日が要るため）"
        )
    months = today.year * 12 + (today.month - 1) - keep_months
    return dt.date(months // 12, months % 12 + 1, 1)


def oldest_trade_date(supabase: Any) -> str | None:
    res = (
        supabase.table("daily_prices")
        .select("trade_date")
        .order("trade_date", desc=False)
        .limit(1)
        .execute()
    )
    data = res.data or []
    return data[0]["trade_date"] if data else None


def count_before(supabase: Any, cutoff: str) -> int:
    res = (
        supabase.table("daily_prices")
        .select("trade_date", count="exact")
        .lt("trade_date", cutoff)
        .limit(1)
        .execute()
    )
    return int(res.count or 0)


def prune(
    supabase: Any,
    cutoff: dt.date,
    dry_run: bool = False,
    wait_sec: float = DAY_WAIT_SEC,
    sleep: Any = time.sleep,
) -> int:
    """cutoff より前の日足を古い日から 1 日ずつ消し、消した日数を返す。"""
    limit = cutoff.isoformat()
    total = count_before(supabase, limit)
    print(f"{limit} より前の日足: {total} 行")
    if dry_run or total == 0:
        if dry_run:
            print("確認だけで、消していません（--dry-run）")
        return 0
    days = 0
    while True:
        day = oldest_trade_date(supabase)
        if day is None or day >= limit:
            break
        supabase.table("daily_prices").delete().eq("trade_date", day).execute()
        days += 1
        sleep(wait_sec)
    left = count_before(supabase, limit)
    print(f"{days} 営業日分を消しました。{limit} より前の残り: {left} 行")
    return days


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="古い日足を消す")
    parser.add_argument("--keep-months", type=int, default=KEEP_MONTHS, help="残す月数")
    parser.add_argument("--dry-run", action="store_true", help="消す行数を出すだけにする")
    args = parser.parse_args(argv)
    today = dt.datetime.now(JST).date()
    try:
        cutoff = cutoff_date(today, args.keep_months)
    except ValueError as e:
        parser.error(str(e))

    from supabase import create_client

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    prune(supabase, cutoff, dry_run=args.dry_run)
    return 0


if __name__ == "__main__":
    sys.exit(main())
