"""過去検証の実行（issue #250）の単体テスト。Supabase は偽物。"""

from __future__ import annotations

import pytest

from jpsc.backtest import run as bt_run

DATES = [f"2026-01-{d:02d}" for d in range(5, 10)]  # 5 営業日
TRAIN = DATES[:2]
TEST = DATES[2:]


class Result:
    def __init__(self, data):
        self.data = data


class Query:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.rng, self.lim, self.sort = [], None, None, []

    def select(self, *_a, **_k):
        return self

    def eq(self, k, v):
        self.filters.append((k, "eq", v))
        return self

    def gte(self, k, v):
        self.filters.append((k, "gte", v))
        return self

    def lte(self, k, v):
        self.filters.append((k, "lte", v))
        return self

    def order(self, k, desc=False):
        self.sort.append(k)
        return self

    def range(self, a, b):
        self.rng = (a, b)
        return self

    def limit(self, n):
        self.lim = n
        return self

    def execute(self):
        rows = self.db.tables.setdefault(self.name, [])
        ops = {
            "eq": lambda a, b: a == b,
            "gte": lambda a, b: a >= b,
            "lte": lambda a, b: a <= b,
        }
        out = rows
        for k, op, v in self.filters:
            out = [r for r in out if ops[op](r[k], v)]
        for k in reversed(self.sort):
            out = sorted(out, key=lambda r: r.get(k) or "")
        if self.rng:
            out = out[self.rng[0] : self.rng[1] + 1]
        if self.lim is not None:
            out = out[: self.lim]
        return Result([dict(r) for r in out])


class FakeSupabase:
    def __init__(self, tables):
        self.tables = tables
        self.reads: list[str] = []

    def table(self, name):
        self.reads.append(name)
        return Query(self, name)


def _metric(date, code, **kw):
    return {
        "metric_date": date,
        "code": code,
        "market_cap": 5e9,
        "avg_turnover_20d": 5e7,
        "pbr": 1.0,
        "psr": 1.0,
        "growth_rate": 0.5,
        "op_growth": 0.3,
        "temperature": "普通",
        "net_cash_ratio": 0.8,
        "dividend_yield": 0.02,
        "flags": [],
        **kw,
    }


def _db(with_metrics=True):
    metrics = (
        [_metric(d, "1111") for d in DATES] + [_metric(d, "2222", market_cap=9e12) for d in DATES]
        if with_metrics
        else []
    )
    return FakeSupabase(
        {
            "stocks": [
                {"code": "1111", "market": "グロース"},
                {"code": "2222", "market": "グロース"},
            ],
            "metrics_daily": metrics,
            "daily_prices": [
                {"code": c, "trade_date": d, "close": 1000 + 10 * i}
                for c in ("1111", "2222")
                for i, d in enumerate(DATES)
            ],
            "index_prices": [
                {"index_code": "TOPIX", "trade_date": d, "close": 2000} for d in DATES
            ],
        }
    )


def _request():
    return {
        "strategy": "endo",
        "params": {"universe": {"min_price_days": 1}},
        "train_from": TRAIN[0],
        "train_to": TRAIN[-1],
        "test_from": TEST[0],
        "test_to": TEST[-1],
    }


def test_営業日ごとにmarketとcloseとprice_daysを付ける():
    """条件: load_days は metrics_daily の行に market、close、price_days（その日までの本数）を付ける。"""
    days = bt_run.load_days(_db(), DATES[0], DATES[-1], {})
    assert [d for d, _ in days] == DATES
    row = {r["code"]: r for r in days[2][1]}["1111"]
    assert row["market"] == "グロース"
    assert row["close"] == 1020
    assert row["price_days"] == 3


def test_price_daysは他のユニバース条件を満たす銘柄だけ数える():
    """条件: 時価総額などで除外される銘柄の price_days は数えない（0 のまま）。"""
    days = bt_run.load_days(_db(), DATES[0], DATES[-1], {})
    rows = {r["code"]: r for r in days[-1][1]}
    assert rows["1111"]["price_days"] == 5
    assert rows["2222"]["price_days"] == 0


def test_同じ銘柄の日足は1回の実行で使い回す():
    """条件: 銘柄ごとの日足の読み込みは 1 回だけ。"""
    db = _db()
    bt_run.load_days(db, DATES[0], DATES[-1], {})
    # 営業日ごとの終値 5 回 + 条件を満たす 1111 の日足 1 回（5 日分を使い回す）
    assert db.reads.count("daily_prices") == 6


def test_指標と終値は営業日ごとにeqで読む(monkeypatch):
    """条件: metrics_daily と daily_prices は期間ではなく営業日ごとに .eq で読む。"""
    seen = []
    real = Query.execute

    def spy(self):
        seen.append((self.name, list(self.filters)))
        return real(self)

    monkeypatch.setattr(Query, "execute", spy)
    bt_run.load_days(_db(), DATES[0], DATES[-1], {})
    for name, key in (("metrics_daily", "metric_date"), ("daily_prices", "trade_date")):
        day_queries = [fs for n, fs in seen if n == name and all(k != "code" for k, _, _ in fs)]
        ops = [op for fs in day_queries for k, op, _ in fs if k == key]
        assert ops
        assert set(ops) == {"eq"}


def test_一時的な失敗は3回まで再試行する(monkeypatch):
    """条件: 1 回の問い合わせが失敗しても 3 回まで待って再試行し、3 回目も失敗したら例外。"""
    monkeypatch.setattr(bt_run.time, "sleep", lambda _s: None)
    calls = []

    def flaky():
        calls.append(1)
        if len(calls) < 3:
            raise ConnectionError("切断")
        return "ok"

    assert bt_run._retry(flaky) == "ok"
    assert len(calls) == 3
    calls.clear()

    def always():
        calls.append(1)
        raise ConnectionError("切断")

    with pytest.raises(ConnectionError):
        bt_run._retry(always)
    assert len(calls) == 3


def test_候補の銘柄だけ終値を読む():
    """条件: load_closes は指定した銘柄の {銘柄: {営業日: 終値}} を返す。"""
    out = bt_run.load_closes(_db(), {"1111"}, DATES[0], DATES[-1])
    assert set(out) == {"1111"}
    assert out["1111"][DATES[1]] == 1010.0


def test_executeは調整用と確認用を別々に計算する():
    """条件: execute は {"train": …, "test": …} を返し、期間ごとに計算する。"""
    res = bt_run.execute(_db(), _request())
    assert set(res) == {"train", "test"}
    assert res["train"]["candidate_days"] == 2
    assert res["test"]["candidate_days"] == 3


def test_指標が無い期間は例外():
    """条件: metrics_daily が 1 日も無い期間は NoMetricsError。"""
    with pytest.raises(bt_run.NoMetricsError) as e:
        bt_run.execute(_db(with_metrics=False), _request())
    assert str(e.value) == "この期間の指標がありません。過去の指標を計算してください"


def test_営業日の一覧は指標の日とTOPIXの日を合わせる():
    """確認用の後の値動きでも N 営業日後を数えられるよう、TOPIX の日（期間の後）も含める。"""
    days = [("2026-12-01", []), ("2026-12-02", [])]
    topix = {"2026-12-02": 2000.0, "2026-12-03": 2010.0, "2026-12-04": 2020.0}
    assert bt_run.business_calendar(days, topix) == [
        "2026-12-01",
        "2026-12-02",
        "2026-12-03",
        "2026-12-04",
    ]
