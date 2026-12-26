"""過去検証の実行: データを読み、調整用と確認用の期間を別々に計算する。"""

from __future__ import annotations

import argparse
import bisect
import datetime as dt
import os
import sys
import time
from collections.abc import Callable
from typing import Any

from jpsc.backtest.engine import run_backtest
from jpsc.catalyst import apply_rules
from jpsc.edinet_metrics import owner_ratio
from jpsc.ingest.topix import load_topix
from jpsc.notify import send
from jpsc.notify.run import load_rules, save_notifications
from jpsc.screening.merged import screen_merged
from jpsc.screening.rules import _exclusion_reason, merge_params, screen
from jpsc.screening.run import _fetch_all

MAX_PER_RUN = 3
HORIZON = 20
STRATEGY_NAMES = {"kiyohara": "清原流", "endo": "遠藤流", "merged": "合流"}
DOC_CHUNK = 100  # in_ で 1 回に問い合わせる書類の数
DAYS_PER_YEAR = 365.25
JST = dt.timezone(dt.timedelta(hours=9))
BUSY_FROM, BUSY_TO = dt.time(18, 0), dt.time(20, 0)  # 日次処理の時間（日本時間）
BUSY_MESSAGE = "日次処理の時間のため、あとで処理します"
CLOSE_MARGIN_DAYS = 50  # test_to の 30 営業日後までを含める暦日の余裕
READ_ATTEMPTS = 3  # 1 回の問い合わせの試行回数
READ_RETRY_WAIT_SEC = 2.0
SMALL_CAP_LIMIT = 30_000_000_000  # 小型株平均の時価総額の上限（300 億円、これ未満）
SMALL_CAP_MARKETS = ("プライム", "スタンダード", "グロース")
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
            rows = _retry(
                lambda: _fetch_all(
                    lambda: (
                        self.supabase.table("daily_prices")
                        .select("trade_date")
                        .eq("code", code)
                        .lte("trade_date", self.end)
                        .order("trade_date")
                    )
                )
            )
            self._dates[code] = [r["trade_date"] for r in rows]
        return bisect.bisect_right(self._dates[code], date)


def _retry(fn: Callable[[], Any]) -> Any:
    """一時的な通信エラーや時間切れに備えて、3 回まで待って再試行する。"""
    for attempt in range(1, READ_ATTEMPTS + 1):
        try:
            return fn()
        except Exception:  # 通信の切断や時間切れは再試行する
            if attempt == READ_ATTEMPTS:
                raise
            time.sleep(READ_RETRY_WAIT_SEC * attempt)


def _has_metrics(supabase: Any, date: str) -> bool:
    res = supabase.table("metrics_daily").select("code").eq("metric_date", date).limit(1).execute()
    return bool(res.data)


def _jst_date(value: Any) -> str | None:
    """timestamptz の文字列を日本時間の日付（YYYY-MM-DD）にする。値が無ければ None。"""
    if not value:
        return None
    ts = dt.datetime.fromisoformat(str(value))
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=JST)
    return ts.astimezone(JST).date().isoformat()


class _MergedAttrs:
    """合流戦略の属性を、その日までに提出された書類だけから付ける。"""

    def __init__(self, supabase: Any):
        self.profiles: dict[str, list[dict[str, Any]]] = {}
        rows = _retry(
            lambda: _fetch_all(
                lambda: (
                    supabase.table("company_profiles")
                    .select("code,period_end,submitted_at,listed_on,founder_active,average_age")
                    .order("code")
                    .order("period_end")
                )
            )
        )
        for p in rows:
            p["submitted"] = _jst_date(p.get("submitted_at"))
            self.profiles.setdefault(p["code"], []).append(p)
        # 大株主は書類（doc_id）ごとにまとめ、書類の提出日で見える日を決める
        holders = _retry(
            lambda: _fetch_all(
                lambda: supabase.table("shareholders").select("*").order("code").order("id")
            )
        )
        doc_ids = sorted({h["doc_id"] for h in holders})
        submitted: dict[str, str | None] = {}
        for i in range(0, len(doc_ids), DOC_CHUNK):
            part = doc_ids[i : i + DOC_CHUNK]
            docs = _retry(
                lambda part=part: (
                    supabase.table("edinet_documents")
                    .select("doc_id,submitted_at")
                    .in_("doc_id", part)
                    .execute()
                    .data
                    or []
                )
            )
            submitted.update({d["doc_id"]: _jst_date(d.get("submitted_at")) for d in docs})
        # code -> [(提出日, as_of, doc_id, その書類の行)]
        self.docs: dict[str, list[tuple[str, str, str, list[dict[str, Any]]]]] = {}
        by_doc: dict[tuple[str, str], list[dict[str, Any]]] = {}
        for h in holders:
            by_doc.setdefault((h["code"], h["doc_id"]), []).append(h)
        for (code, doc_id), doc_rows in by_doc.items():
            day = submitted.get(doc_id)
            if day:
                entry = (day, str(doc_rows[0]["as_of"]), doc_id, doc_rows)
                self.docs.setdefault(code, []).append(entry)

    def attrs(self, code: str, date: str) -> dict[str, Any]:
        profiles = self.profiles.get(code, [])
        seen = [p for p in profiles if p["submitted"] and p["submitted"] <= date]
        latest = max(seen, key=lambda p: str(p["period_end"]), default=None)
        # 上場日は変わらない事実なので、提出日に関わらず値のある最新の書類のものを使う
        with_listed = [p for p in profiles if p.get("listed_on")]
        newest = max(with_listed, key=lambda p: str(p["period_end"]), default=None)
        listed_years = None
        if newest:
            listed_on = dt.date.fromisoformat(str(newest["listed_on"])[:10])
            elapsed = (dt.date.fromisoformat(date) - listed_on).days
            listed_years = elapsed / DAYS_PER_YEAR if elapsed >= 0 else None
        visible = [d for d in self.docs.get(code, []) if d[0] <= date]
        best = max(visible, key=lambda d: (d[1], d[2]), default=None)
        age = latest.get("average_age") if latest else None
        return {
            "listed_years": listed_years,
            "founder_active": latest.get("founder_active") if latest else None,
            "average_age": float(age) if age is not None else None,
            "owner_ratio": owner_ratio(best[3]) if best else None,
        }


def load_days(
    supabase: Any, start: str, end: str, params: dict[str, Any], strategy: str | None = None
) -> list[tuple]:
    """start〜end の営業日ごとに、market、close、price_days を付けた行を古い順に返す。

    1 回の問い合わせを軽くするため、日付を 1 日ずつ `.eq` で読む。
    strategy が merged のときは、その日までの書類から listed_years などの属性も付ける。
    """
    by_date: dict[str, list[dict[str, Any]]] = {}
    day, last = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    while day <= last:
        date = day.isoformat()
        day += dt.timedelta(days=1)
        if not _retry(lambda date=date: _has_metrics(supabase, date)):
            continue
        by_date[date] = _retry(
            lambda date=date: _fetch_all(
                lambda: (
                    supabase.table("metrics_daily")
                    .select("*")
                    .eq("metric_date", date)
                    .order("code")
                )
            )
        )
    if not by_date:
        return []
    stocks = _retry(
        lambda: _fetch_all(lambda: supabase.table("stocks").select("code,market").order("code"))
    )
    market = {s["code"]: s.get("market") for s in stocks}
    close: dict[tuple[str, str], Any] = {}
    for date in by_date:
        prices = _retry(
            lambda date=date: _fetch_all(
                lambda: (
                    supabase.table("daily_prices")
                    .select("code,close")
                    .eq("trade_date", date)
                    .order("code")
                )
            )
        )
        close.update({(date, p["code"]): p.get("close") for p in prices})
    # price_days 以外の条件を満たす銘柄だけ本数を数える（load_metrics と同じ考え方）
    universe = {**merge_params(params)["universe"], "min_price_days": 0}
    counter = _PriceDays(supabase, max(by_date))
    merged = _MergedAttrs(supabase) if strategy == "merged" else None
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
            if merged:
                row.update(merged.attrs(code, date))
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


def load_universe_closes(supabase: Any, dates: list[str]) -> dict[str, dict[str, float]]:
    """ユニバース全銘柄の {code: {営業日: 終値}}。時間切れを避けるため 1 日ずつ .eq で読む。"""
    out: dict[str, dict[str, float]] = {}
    for date in dates:
        rows = _retry(
            lambda date=date: _fetch_all(
                lambda: (
                    supabase.table("daily_prices")
                    .select("code,close")
                    .eq("trade_date", date)
                    .order("code")
                )
            )
        )
        for r in rows:
            if r.get("close") is not None:
                out.setdefault(r["code"], {})[date] = float(r["close"])
    return out


def small_cap_members(days: list[tuple]) -> dict[str, set[str]]:
    """営業日ごとの小型株の集合。戦略と条件に関わらず同じ（市場と時価総額だけで決める）。"""
    return {
        date: {
            r["code"]
            for r in rows
            if r.get("market") in SMALL_CAP_MARKETS
            and r.get("market_cap") is not None
            and 0 < r["market_cap"] < SMALL_CAP_LIMIT
        }
        for date, rows in days
    }


def _candidates(rows: list[dict[str, Any]], params: dict[str, Any], strategy: str) -> list[Any]:
    if strategy == "merged":
        return screen_merged(rows, params).merged
    return getattr(screen(rows, params), strategy)


def execute(supabase: Any, bt: dict[str, Any]) -> dict[str, Any]:
    """1 件の依頼を計算し、train と test の結果を返す。"""
    params = bt.get("params") or {}
    strategy = bt["strategy"]
    start = min(bt["train_from"], bt["test_from"])
    days = load_days(supabase, start, bt["test_to"], params, strategy)
    train = [d for d in days if bt["train_from"] <= d[0] <= bt["train_to"]]
    test = [d for d in days if bt["test_from"] <= d[0] <= bt["test_to"]]
    if not train or not test:
        raise NoMetricsError(NO_METRICS)
    codes = {c.code for _, rows in days for c in _candidates(rows, params, strategy)}
    end = (dt.date.fromisoformat(bt["test_to"]) + dt.timedelta(days=CLOSE_MARGIN_DAYS)).isoformat()
    closes = load_closes(supabase, codes, start, end)
    topix = load_topix(supabase, start, end)
    calendar = business_calendar(days, topix)
    universe_closes = load_universe_closes(supabase, [d for d in calendar if start <= d <= end])
    members = small_cap_members(days)

    def calc(part: list[tuple]) -> dict[str, Any]:
        return run_backtest(
            part, params, strategy, closes, topix, calendar, universe_closes, members
        )

    return {"train": calc(train), "test": calc(test)}


def business_calendar(days: list[tuple], topix: dict[str, float]) -> list[str]:
    """N 営業日後を数えるための営業日の一覧。指標がある日と、TOPIX がある日（期間の後も含む）を合わせる。

    調整用の終わり近くの候補は確認用の期間の値動きで、確認用の終わり近くの候補は
    その後の値動きで、N 営業日後まで数えられる。
    """
    return sorted({d for d, _ in days} | set(topix))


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


def _test_return(results: dict[str, Any]) -> float | None:
    horizons = (results.get("test") or {}).get("horizons") or {}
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
        shown = f"{ret * 100:+.1f}%" if ret is not None else "—"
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
    try:
        results = execute(supabase, bt)
        update: dict[str, Any] = {"status": "done", "results": results, "error": None}
    except Exception as e:  # noqa: BLE001 失敗は記録して次の依頼へ
        error = str(e) if isinstance(e, NoMetricsError) else f"{type(e).__name__}: {str(e)[:200]}"
        update = {"status": "failed", "error": error}
        print(f"過去検証 {bt['id']}: 失敗（{error}）", file=sys.stderr)
    update["finished_at"] = dt.datetime.now(dt.UTC).isoformat()
    supabase.table("backtests").update(update).eq("id", bt["id"]).execute()
    ok = update["status"] == "done"
    try:
        return ok, _notify(supabase, bt, results, date)
    except Exception as e:  # noqa: BLE001 通知の失敗で結果は消さない
        print(f"通知を作れませんでした: {type(e).__name__}", file=sys.stderr)
        return ok, 0


def _pending(supabase: Any, limit: int) -> list[dict[str, Any]]:
    return (
        supabase.table("backtests")
        .select("*")
        .eq("status", "requested")
        .order("requested_at")
        .limit(limit)
        .execute()
        .data
        or []
    )


def is_busy(now: dt.datetime) -> bool:
    """日本時間の 18:00〜20:00 は日次処理の時間。"""
    return BUSY_FROM <= now.astimezone(JST).time() < BUSY_TO


def check(supabase: Any) -> int:
    """依頼の有無を出し、GITHUB_OUTPUT があれば pending=true/false も書く。"""
    found = bool(_pending(supabase, 1))
    print("あり" if found else "なし")
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(f"pending={'true' if found else 'false'}\n")
    return 0


def run(supabase: Any, service_account_json: str = "", now: dt.datetime | None = None) -> int:
    """requested の依頼を古い順に最大 3 件処理する。失敗が 1 件でもあれば 1。"""
    now = now or dt.datetime.now(JST)
    if is_busy(now):
        print(BUSY_MESSAGE)
        return 0
    date = now.astimezone(JST).date().isoformat()
    pending = _pending(supabase, MAX_PER_RUN)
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
    parser = argparse.ArgumentParser(description="過去検証の依頼を処理する")
    parser.add_argument("--check", action="store_true", help="依頼の有無だけを出す")
    args = parser.parse_args(argv)

    from supabase import create_client

    from jpsc.config import Config

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    if args.check:
        return check(supabase)
    return run(supabase, os.environ.get("FIREBASE_SERVICE_ACCOUNT", ""))
