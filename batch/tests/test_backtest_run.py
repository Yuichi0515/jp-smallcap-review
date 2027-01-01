"""過去検証の実行（issue #250）の単体テスト。Supabase は偽物。"""

from __future__ import annotations

import datetime as dt

import pytest

from jpsc.backtest import run as bt_run
from jpsc.screening import merged_attrs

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

    def in_(self, k, v):
        self.filters.append((k, "in", v))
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
            "in": lambda a, b: a in b,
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
        # 分割が無いので、調整後の終値は元の終値と同じ
        self.tables = {"adjusted_prices": tables["daily_prices"], **tables}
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
    monkeypatch.setattr(merged_attrs.time, "sleep", lambda _s: None)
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


def _merged_db():
    """1111 は 1/7（日本時間）に提出された書類と、古い書類を持つ。"""
    db = _db()
    db.tables["company_profiles"] = [
        {
            "code": "1111",
            "period_end": "2025-12-31",
            "submitted_at": "2026-01-06T15:30:00+00:00",  # 日本時間 1/7 0:30
            "listed_on": "2020-01-05",
            "founder_active": True,
            "average_age": 35.5,
        },
        {
            "code": "1111",
            "period_end": "2024-12-31",
            "submitted_at": "2025-03-01T00:00:00+09:00",
            "listed_on": None,
            "founder_active": False,
            "average_age": 40,
        },
    ]
    db.tables["shareholders"] = [
        {
            "id": 1,
            "code": "1111",
            "as_of": "2025-12-31",
            "doc_id": "D2",
            "ratio": 0.3,
            "is_officer": True,
        },
        {
            "id": 2,
            "code": "1111",
            "as_of": "2025-12-31",
            "doc_id": "D2",
            "ratio": 0.1,
            "is_officer": False,
        },
        {
            "id": 3,
            "code": "1111",
            "as_of": "2024-12-31",
            "doc_id": "D1",
            "ratio": 0.05,
            "is_officer": True,
        },
    ]
    db.tables["edinet_documents"] = [
        {"doc_id": "D2", "submitted_at": "2026-01-06T15:30:00+00:00"},
        {"doc_id": "D1", "submitted_at": "2025-03-01T00:00:00+09:00"},
    ]
    return db


def _rows(db, strategy="merged"):
    days = bt_run.load_days(db, DATES[0], DATES[-1], {}, strategy)
    return {d: {r["code"]: r for r in rows} for d, rows in days}


def test_合流のとき各日の行に4つの属性を付ける():
    """条件: strategy = 'merged' のとき、各日の行に listed_years、founder_active、average_age、owner_ratio を付ける。"""
    row = _rows(_merged_db())[DATES[-1]]["1111"]
    assert {"listed_years", "founder_active", "average_age", "owner_ratio"} <= set(row)


def test_提出前の日は新しい書類の値を使わず提出日から使う():
    """条件: 日本時間 1/7 提出の書類は、1/6 の行では使わず（古い書類の値）、1/7 の行から使う。"""
    rows = _rows(_merged_db())
    before, after = rows["2026-01-06"]["1111"], rows["2026-01-07"]["1111"]
    assert (before["founder_active"], before["average_age"]) == (False, 40.0)
    assert (after["founder_active"], after["average_age"]) == (True, 35.5)
    assert before["owner_ratio"] == 0.05
    assert after["owner_ratio"] == pytest.approx(0.3)


def test_書類が無い銘柄の属性はnull():
    """条件: 提出済みの書類が無ければ average_age などは null。"""
    row = _rows(_merged_db())["2026-01-05"]["2222"]
    assert row["founder_active"] is None and row["average_age"] is None
    assert row["owner_ratio"] is None and row["listed_years"] is None


def test_最初の書類より前の日はnull():
    """例: 1/7 提出の書類しか無い銘柄で、1/6 の行の average_age は null、1/7 の行には値が入る。"""
    db = _merged_db()
    db.tables["company_profiles"] = db.tables["company_profiles"][:1]
    rows = _rows(db)
    assert rows["2026-01-06"]["1111"]["average_age"] is None
    assert rows["2026-01-07"]["1111"]["average_age"] == 35.5


def test_上場年数は提出日に関わらず値のある最新の書類の上場日で数える():
    """条件: listed_years は（その日 − listed_on）÷ 365.25。提出前の日でも使い、上場日がその日より後なら null。"""
    db = _merged_db()
    expected = (dt.date(2026, 1, 6) - dt.date(2020, 1, 5)).days / 365.25
    assert _rows(db)["2026-01-06"]["1111"]["listed_years"] == pytest.approx(expected)
    db.tables["company_profiles"][0]["listed_on"] = "2026-01-08"
    assert _rows(db)["2026-01-07"]["1111"]["listed_years"] is None


def test_合流以外の依頼では属性を付けない():
    """条件: kiyohara と endo の行は今までと同じ（属性を付けず、書類のテーブルも読まない）。"""
    db = _merged_db()
    row = _rows(db, "endo")[DATES[-1]]["1111"]
    assert "owner_ratio" not in row
    assert "company_profiles" not in db.reads


def test_全銘柄の終値を1日ずつeqで読む():
    """条件: universe_closes はユニバース全銘柄の {銘柄: {営業日: 終値}} で、1 日ずつ .eq で読む。"""
    out = bt_run.load_universe_closes(_db(), DATES)
    assert set(out) == {"1111", "2222"}
    assert out["2222"][DATES[1]] == 1010.0


@pytest.mark.parametrize("strategy", ["kiyohara", "endo", "merged"])
def test_executeは全ての流派でuniverse_closesを渡す(monkeypatch, strategy):
    """条件: kiyohara、endo、merged のどれでも run_backtest に universe_closes を渡す。"""
    seen = []
    real = bt_run.run_backtest

    def spy(*args, **kw):
        seen.append(args[6] if len(args) > 6 else kw.get("universe_closes"))
        return real(*args, **kw)

    monkeypatch.setattr(bt_run, "run_backtest", spy)
    res = bt_run.execute(_merged_db(), {**_request(), "strategy": strategy})
    assert len(seen) == 2 and all(s and "1111" in s for s in seen)
    assert "avg_excess_universe" in res["test"]["horizons"][5]


def test_小型株の集合は市場と時価総額で決める():
    """条件: 時価総額が 0 超 300 億円未満で、プライム・スタンダード・グロースの銘柄だけ。market_cap が無い銘柄は入れない。"""
    rows = [
        {"code": "1", "market": "グロース", "market_cap": 5e9},
        {"code": "2", "market": "プライム", "market_cap": 2.9e10},
        {"code": "3", "market": "スタンダード", "market_cap": 3e10},
        {"code": "4", "market": "グロース", "market_cap": 0},
        {"code": "5", "market": "グロース", "market_cap": None},
        {"code": "6", "market": "ETF", "market_cap": 1e9},
        {"code": "7", "market": None, "market_cap": 1e9},
    ]
    assert bt_run.small_cap_members([("d", rows)]) == {"d": {"1", "2"}}


@pytest.mark.parametrize("strategy", ["kiyohara", "endo", "merged"])
def test_executeは全ての流派で同じ小型株の集合を渡す(monkeypatch, strategy):
    """条件: universe_members は戦略と条件に関わらず同じ。大型株は入らない。"""
    seen = []
    real = bt_run.run_backtest

    def spy(*args, **kw):
        seen.append(args[7] if len(args) > 7 else kw.get("universe_members"))
        return real(*args, **kw)

    monkeypatch.setattr(bt_run, "run_backtest", spy)
    bt_run.execute(_merged_db(), {**_request(), "strategy": strategy})
    assert len(seen) == 2 and seen[0] == seen[1]
    assert all(v for v in seen[0].values())


def test_通知に合流v1と出る():
    """条件: STRATEGY_NAMES に merged（合流）を足し、通知に「合流 v1」と出る。"""
    n = bt_run.build_notification({"id": "x", "strategy": "merged"}, 1, None)
    assert "合流 v1" in n["title"]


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
