"""jpsc.forecast（見通しの保存と答え合わせ）のテスト（Supabase はモック）。"""

import itertools
from datetime import date, timedelta
from types import SimpleNamespace

from jpsc import forecast as fc

BASE = date(2026, 8, 10)  # 月曜


class Result:
    def __init__(self, data):
        self.data = data


class Q:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.op, self.payload = [], "select", None
        self.rng = self.lim = self.conflict = None
        self.sort = None

    def select(self, cols, count=None):
        return self

    def eq(self, k, v):
        self.filters.append((k, "eq", v))
        return self

    def lte(self, k, v):
        self.filters.append((k, "lte", v))
        return self

    def gt(self, k, v):
        self.filters.append((k, "gt", v))
        return self

    def is_(self, k, v):
        self.filters.append((k, "null", None))
        return self

    def order(self, k, desc=False):
        self.sort = (k, desc)
        return self

    def range(self, a, b):
        self.rng = (a, b)
        return self

    def limit(self, n):
        self.lim = n
        return self

    def upsert(self, rows, on_conflict=None):
        self.op, self.payload, self.conflict = "upsert", rows, on_conflict
        return self

    def update(self, row):
        self.op, self.payload = "update", row
        return self

    def _match(self, r):
        for k, op, v in self.filters:
            x = r.get(k)
            ok = {
                "eq": lambda: x == v,
                "lte": lambda: x is not None and x <= v,
                "gt": lambda: x is not None and x > v,
                "null": lambda: x is None,
            }[op]()
            if not ok:
                return False
        return True

    def execute(self):
        table = self.db.tables.setdefault(self.name, [])
        if self.op == "upsert":
            keys = self.conflict.split(",")
            for row in self.payload:
                for old in table:
                    if all(old[k] == row[k] for k in keys):
                        old.update(row)
                        break
                else:
                    table.append({"id": next(self.db.ids), **row})
            return Result(self.payload)
        rows = [r for r in table if self._match(r)]
        if self.op == "update":
            for r in rows:
                r.update(self.payload)
            return Result(rows)
        if self.sort:
            rows.sort(key=lambda r: r[self.sort[0]], reverse=self.sort[1])
        if self.rng:
            rows = rows[self.rng[0] : self.rng[1] + 1]
        if self.lim is not None:
            rows = rows[: self.lim]
        return Result([dict(r) for r in rows])


class FakeSupabase:
    def __init__(self, tables=None, users=("u1",)):
        self.tables = tables or {}
        self.ids = itertools.count(1000)
        self.auth = SimpleNamespace(
            admin=SimpleNamespace(list_users=lambda: [SimpleNamespace(id=u) for u in users])
        )

    def table(self, name):
        return Q(self, name)


def prices(code, start, closes):
    return [
        {"code": code, "trade_date": (start + timedelta(days=i)).isoformat(), "close": c}
        for i, c in enumerate(closes)
    ]


def history(code, n=61, end=BASE):
    """end で終わる n 日分の日足（毎日連続の日付。値は少し揺らす）。"""
    start = end - timedelta(days=n - 1)
    return prices(code, start, [100 + (i % 3) for i in range(n)])


def cand(code, strategy, day=BASE):
    return {"user_id": "u1", "run_date": day.isoformat(), "code": code, "strategy": strategy}


def fcs(db):
    return db.tables.get("forecasts", [])


def test_候補の銘柄に1d_5d_20dの見通しを作る():
    """候補の銘柄（戦略をまたいで重複は 1 回）に 3 つの時間軸の見通しを upsert し、predicted などを入れる。"""
    db = FakeSupabase(
        {
            "candidates": [cand("A", "kiyohara"), cand("A", "endo"), cand("B", "endo")],
            "daily_prices": history("A") + history("B"),
        }
    )
    assert fc.save_forecasts(db, "u1", BASE.isoformat()) == 6
    rows = {(r["code"], r["horizon"]): r for r in fcs(db)}
    assert sorted(rows) == [(c, h) for c in "AB" for h in ("1d", "20d", "5d")]
    r = rows[("A", "5d")]
    assert r["user_id"] == "u1" and r["base_date"] == "2026-08-10"
    assert r["base_close"] == 100 + (60 % 3)
    assert set(r["predicted"]) == {"sigma", "k"} and r["predicted"]["k"] == 1.0
    assert r["range_low"] < r["base_close"] < r["range_high"]
    assert r["due_date"] == "2026-08-17"


def test_終値が足りない銘柄は作らない():
    """直近 61 日の終値が無い銘柄の見通しは作らない。"""
    db = FakeSupabase(
        {
            "candidates": [cand("A", "endo"), cand("S", "endo")],
            "daily_prices": history("A") + history("S", n=60),
        }
    )
    assert fc.save_forecasts(db, "u1", BASE.isoformat()) == 3
    assert {r["code"] for r in fcs(db)} == {"A"}


def forecast_row(h="1d", **kw):
    row = {
        "id": 1,
        "user_id": "u1",
        "code": "A",
        "horizon": h,
        "base_date": "2026-08-10",
        "base_close": 100.0,
        "range_low": 95.0,
        "range_high": 105.0,
        "due_date": "2026-08-11",
        "actual_close": None,
        "verdict": None,
    }
    return {**row, **kw}


def test_期日が来た見通しを答え合わせする():
    """h 本目の終値で actual_close、return_pct、verdict、actual を書き、h 本に満たないものは触らない。"""
    db = FakeSupabase(
        {
            "forecasts": [
                forecast_row("1d", id=1),
                forecast_row("5d", id=2),
                forecast_row("20d", id=3),
                forecast_row("1d", id=4, code="B"),
            ],
            "daily_prices": prices("A", date(2026, 8, 11), [101, 102, 103, 104, 120, 90])
            + prices("B", date(2026, 8, 10), [100]),
        }
    )
    stats = fc.settle_forecasts(db, "u1")
    by_id = {r["id"]: r for r in fcs(db)}
    assert (by_id[1]["actual_close"], by_id[1]["verdict"]) == (101.0, "hit")
    assert by_id[1]["return_pct"] == 101.0 / 100.0 - 1
    assert by_id[1]["actual"]["close"] == 101.0
    assert (by_id[2]["actual_close"], by_id[2]["verdict"]) == (120.0, "miss")
    assert by_id[3]["actual_close"] is None and by_id[3]["verdict"] is None
    assert by_id[4]["actual_close"] is None
    assert stats["1d"] == {"count": 1, "hit": 1}
    assert stats["5d"] == {"count": 1, "hit": 0}
    assert stats["20d"] == {"count": 0, "hit": 0}


def test_2回実行しても行は増えず答え合わせ済みは変わらない():
    """同じ日に 2 回実行しても行は増えず、答え合わせ済みの行は変わらない。"""
    db = FakeSupabase({"candidates": [cand("A", "endo")], "daily_prices": history("A")})
    assert fc.run(db, BASE.isoformat()) == 0
    # 翌日の日足が入り、1d が答え合わせされる
    db.tables["daily_prices"] += prices("A", BASE + timedelta(days=1), [100.5])
    fc.run(db, BASE.isoformat())
    done = {r["horizon"]: dict(r) for r in fcs(db)}
    assert len(done) == 3 and done["1d"]["verdict"] == "hit"
    fc.run(db, BASE.isoformat())
    assert len(fcs(db)) == 3
    assert {r["horizon"]: r for r in fcs(db)}["1d"] == done["1d"]


def test_終わりに件数と的中数を出す(capsys):
    """作った見通しの件数と、時間軸ごとの答え合わせの件数と的中数を出す。"""
    db = FakeSupabase(
        {
            "candidates": [cand("A", "endo")],
            "daily_prices": history("A")
            + prices("A", BASE + timedelta(days=1), [100.5])
            + prices("Z", date(2026, 8, 10), [100, 100]),
            "forecasts": [forecast_row("1d", id=9, code="Z", base_date="2026-08-10")],
        }
    )
    fc.run(db, BASE.isoformat())
    out = capsys.readouterr().out
    assert "作った見通し: 3 件" in out
    assert "答え合わせ（1d）: 2 件、的中 2 件" in out
    assert "答え合わせ（5d）: 0 件、的中 0 件" in out


def test_ユーザーが1人でないと失敗する():
    """保存先のユーザーはスクリーニングと同じ方法で決める。1 人でなければ終了コード 1。"""
    assert fc.run(FakeSupabase(users=("u1", "u2")), BASE.isoformat()) == 1
