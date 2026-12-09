"""screening.run のテスト（Supabase はモック）。"""

from types import SimpleNamespace

import pytest

from jpsc.screening import run
from jpsc.screening.rules import DEFAULT_PARAMS

DATE = "2026-08-10"


class Result:
    def __init__(self, data, count=None):
        self.data, self.count = data, count


class FakeQuery:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.rng, self.lim = [], None, None
        self.want_count, self.inserted = False, None

    def select(self, cols, count=None):
        self.want_count = bool(count)
        return self

    def eq(self, k, v):
        self.filters.append((k, "eq", v))
        return self

    def lte(self, k, v):
        self.filters.append((k, "lte", v))
        return self

    def order(self, k, desc=False):
        return self

    def range(self, a, b):
        self.rng = (a, b)
        return self

    def limit(self, n):
        self.lim = n
        return self

    def insert(self, row):
        self.inserted = row
        return self

    def execute(self):
        if self.inserted is not None:
            self.db.inserts.append((self.name, self.inserted))
            return Result([self.inserted])
        rows = list(self.db.tables.get(self.name, []))
        for k, op, v in self.filters:
            rows = [r for r in rows if (r[k] == v if op == "eq" else r[k] <= v)]
        total = len(rows)
        if self.rng:
            self.db.ranges.append((self.name, *self.rng))
            rows = rows[self.rng[0] : self.rng[1] + 1]
        if self.lim is not None:
            rows = rows[: self.lim]
        return Result(rows, total if self.want_count else None)


class FakeAdmin:
    def __init__(self, users):
        self.users = users

    def list_users(self):
        return self.users


class FakeSupabase:
    def __init__(self, tables=None, users=()):
        self.tables = tables or {}
        self.inserts, self.ranges = [], []
        self.auth = SimpleNamespace(admin=FakeAdmin(list(users)))

    def table(self, name):
        return FakeQuery(self, name)


def user(uid, email="a@example.com"):
    return SimpleNamespace(id=uid, email=email)


def test_ユーザーが1人ならそのuser_idを返す():
    """Auth のユーザーが 1 人だけのとき、その user_id を使う。"""
    assert run.resolve_user_id(FakeSupabase(users=[user("u1")])) == "u1"


@pytest.mark.parametrize("users", [[], [user("u1"), user("u2")]])
def test_ユーザーが0人か2人以上なら人数だけの例外(users):
    """0 人か 2 人以上なら、人数だけを含む例外（メールアドレスは出さない）。"""
    with pytest.raises(run.UserResolveError) as e:
        run.resolve_user_id(FakeSupabase(users=users))
    assert str(len(users)) in str(e.value)
    assert "example.com" not in str(e.value)


def test_有効な条件セットがあればそれを返す():
    """戦略ごとに is_active = true の行を返す。"""
    active = {"user_id": "u1", "strategy": "kiyohara", "is_active": True, "version": 3}
    old = {"user_id": "u1", "strategy": "kiyohara", "is_active": False, "version": 2}
    other = {"user_id": "u2", "strategy": "endo", "is_active": True, "version": 9}
    endo = {"user_id": "u1", "strategy": "endo", "is_active": True, "version": 2}
    db = FakeSupabase({"screening_conditions": [active, old, other, endo]})
    out = run.load_conditions(db, "u1")
    assert out["kiyohara"]["version"] == 3
    assert out["endo"]["version"] == 2
    assert db.inserts == []


def test_無ければ初期値のversion1を作って返す():
    """無い戦略は、初期値の params で version = 1、is_active = true の行を作る。"""
    db = FakeSupabase({"screening_conditions": []})
    out = run.load_conditions(db, "u1")
    assert [n for n, _ in db.inserts] == ["screening_conditions"] * 2
    for strategy in ("kiyohara", "endo"):
        row = out[strategy]
        assert (row["version"], row["is_active"], row["user_id"]) == (1, True, "u1")
        assert row["params"] == DEFAULT_PARAMS


def metric(code, **kw):
    base = {
        "code": code,
        "metric_date": DATE,
        "market_cap": 5_000_000_000,
        "pbr": 0.8,
        "avg_turnover_20d": 50_000_000,
    }
    return {**base, **kw}


def prices(code, n, close=500):
    rows = [{"code": code, "trade_date": f"2026-{i:04d}", "close": close} for i in range(n - 1)]
    return rows + [{"code": code, "trade_date": DATE, "close": close}]


def test_指標を全件ページングして読み市場と終値を付ける():
    """1,000 行を超えても全件読み、market と close を付ける。"""
    n = 2500
    db = FakeSupabase(
        {
            "metrics_daily": [metric(f"{i:05d}") for i in range(n)],
            "stocks": [{"code": f"{i:05d}", "market": "グロース"} for i in range(n)],
            "daily_prices": [
                {"code": f"{i:05d}", "trade_date": DATE, "close": i} for i in range(n)
            ],
        }
    )
    rows = run.load_metrics(db, DATE)
    assert len(rows) == n
    assert rows[7]["market"] == "グロース" and rows[7]["close"] == 7
    assert ("metrics_daily", 1000, 1999) in db.ranges


def test_日足の本数はユニバース条件を満たす銘柄だけ数える():
    """price_days 以外の条件を満たす銘柄だけ本数を付け、それ以外は 0。"""
    db = FakeSupabase(
        {
            "metrics_daily": [
                metric("A"),
                metric("B", market_cap=20_000_000_000),  # 時価総額で除外
                metric("C", pbr=None),  # pbr で除外
                metric("D"),  # 終値が安い
            ],
            "stocks": [{"code": c, "market": "プライム"} for c in "ABCD"],
            "daily_prices": prices("A", 70)
            + prices("B", 70)
            + prices("C", 70)
            + prices("D", 70, 50),
        }
    )
    by = {r["code"]: r for r in run.load_metrics(db, DATE)}
    assert by["A"]["price_days"] == 70
    assert by["B"]["price_days"] == by["C"]["price_days"] == by["D"]["price_days"] == 0
    assert by["A"]["close"] == 500


def test_日足の本数はその日までの行だけ数える():
    """その日より後の日足は数えない。"""
    extra = {"code": "A", "trade_date": "2026-09-01", "close": 500}
    db = FakeSupabase(
        {
            "metrics_daily": [metric("A")],
            "stocks": [{"code": "A", "market": "プライム"}],
            "daily_prices": prices("A", 61) + [extra],
        }
    )
    assert run.load_metrics(db, DATE)[0]["price_days"] == 61
