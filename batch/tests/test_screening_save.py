"""候補の保存とコマンド（screening.run の後半）のテスト（Supabase はモック）。"""

from types import SimpleNamespace

from jpsc.screening import run
from jpsc.screening.rules import DEFAULT_PARAMS, Candidate

DATE = "2026-08-10"


class Result:
    def __init__(self, data, count=None):
        self.data, self.count = data, count


class FakeQuery:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.rng, self.op, self.payload = [], None, "select", None
        self.conflict = None

    def select(self, cols, count=None):
        return self

    def eq(self, k, v):
        self.filters.append((k, "eq", v))
        return self

    def lte(self, k, v):
        self.filters.append((k, "lte", v))
        return self

    def in_(self, k, v):
        self.filters.append((k, "in", list(v)))
        return self

    def order(self, k, desc=False):
        return self

    def range(self, a, b):
        self.rng = (a, b)
        return self

    def limit(self, n):
        return self

    def insert(self, row):
        self.op, self.payload = "insert", row
        return self

    def upsert(self, rows, on_conflict=None):
        self.op, self.payload, self.conflict = "upsert", rows, on_conflict
        return self

    def delete(self):
        self.op = "delete"
        return self

    def _match(self, r):
        for k, op, v in self.filters:
            if op == "eq":
                ok = r[k] == v
            elif op == "lte":
                ok = r[k] <= v
            else:
                ok = r[k] in v
            if not ok:
                return False
        return True

    def execute(self):
        table = self.db.tables.setdefault(self.name, [])
        if self.op == "insert":
            table.append(self.payload)
            return Result([self.payload])
        if self.op == "upsert":
            keys = self.conflict.split(",")
            for row in self.payload:
                for old in table:
                    if all(old[k] == row[k] for k in keys):
                        old.update(row)
                        break
                else:
                    table.append(dict(row))
            return Result(self.payload)
        if self.op == "delete":
            self.db.deleted.append(self.name)
            self.db.tables[self.name] = [r for r in table if not self._match(r)]
            return Result([])
        rows = [r for r in table if self._match(r)]
        if self.rng:
            rows = rows[self.rng[0] : self.rng[1] + 1]
        return Result(rows, len(rows))


class FakeSupabase:
    def __init__(self, tables=None, users=("u1",)):
        self.tables = tables or {}
        self.deleted = []
        self.auth = SimpleNamespace(
            admin=SimpleNamespace(list_users=lambda: [SimpleNamespace(id=u) for u in users])
        )

    def table(self, name):
        return FakeQuery(self, name)


def cand(code, score=50.0):
    return Candidate(code, score, [{"metric": "pbr", "value": 0.5, "points": score}])


def cands(db):
    return db.tables.get("candidates", [])


def test_候補をupsertしてrankとconditionを入れる():
    """候補を (user_id, run_date, code, strategy) で upsert し、condition_id、score、rank、reasons を入れる。"""
    db = FakeSupabase()
    run.save_candidates(db, "u1", DATE, "kiyohara", "c1", [cand("A", 80), cand("B", 60)])
    rows = {r["code"]: r for r in cands(db)}
    assert (rows["A"]["rank"], rows["B"]["rank"]) == (1, 2)
    assert rows["A"]["condition_id"] == "c1" and rows["A"]["score"] == 80
    assert rows["A"]["reasons"][0]["metric"] == "pbr"
    assert (rows["A"]["user_id"], rows["A"]["strategy"], rows["A"]["run_date"]) == (
        "u1",
        "kiyohara",
        DATE,
    )


def test_同じ日に2回実行しても行は増えず外れた銘柄は消える():
    """2 回目は行が増えず、今回外れた銘柄の行はその日・その戦略の分だけ消す。"""
    other_day = {"user_id": "u1", "run_date": "2026-08-09", "code": "X", "strategy": "kiyohara"}
    other_strategy = {"user_id": "u1", "run_date": DATE, "code": "Y", "strategy": "endo"}
    db = FakeSupabase({"candidates": [other_day, other_strategy]})
    run.save_candidates(db, "u1", DATE, "kiyohara", "c1", [cand("A"), cand("B")])
    run.save_candidates(db, "u1", DATE, "kiyohara", "c1", [cand("A"), cand("B")])
    assert len(cands(db)) == 4
    run.save_candidates(db, "u1", DATE, "kiyohara", "c1", [cand("B")])
    assert sorted((r["code"], r["strategy"], r["run_date"]) for r in cands(db)) == [
        ("B", "kiyohara", DATE),
        ("X", "kiyohara", "2026-08-09"),
        ("Y", "endo", DATE),
    ]
    assert [r["rank"] for r in cands(db) if r["code"] == "B"] == [1]


def test_候補が0件ならその日その戦略の行を全部消す():
    """今回の候補が 0 件でも、前回の行は消える。"""
    db = FakeSupabase()
    run.save_candidates(db, "u1", DATE, "endo", None, [cand("A")])
    run.save_candidates(db, "u1", DATE, "endo", None, [])
    assert cands(db) == []


def _tables(hot=True):
    def m(code, **kw):
        base = {
            "code": code,
            "metric_date": DATE,
            "market_cap": 5_000_000_000,
            "pbr": 0.8,
            "psr": 0.5,
            "avg_turnover_20d": 50_000_000,
            "net_cash_ratio": 0.8,
            "dividend_yield": 0.02,
            "growth_rate": 0.3,
            "op_growth": 0.1,
            "flags": [],
            "temperature": "平常",
        }
        return {**base, **kw}

    metrics = [
        m("A"),
        m("B", temperature="過熱" if hot else "平常"),
        m("C", market_cap=20_000_000_000),
    ]
    codes = ["A", "B", "C"]
    daily = [
        {"code": c, "trade_date": f"2026-06-{i:02d}", "close": 500}
        for c in codes
        for i in range(1, 29)
    ]
    daily += [
        {"code": c, "trade_date": f"2026-07-{i:02d}", "close": 500}
        for c in codes
        for i in range(1, 29)
    ]
    daily += [
        {"code": c, "trade_date": f"2026-05-{i:02d}", "close": 500}
        for c in codes
        for i in range(1, 29)
    ]
    daily += [{"code": c, "trade_date": DATE, "close": 500} for c in codes]
    return {
        "metrics_daily": metrics,
        "stocks": [{"code": c, "market": "プライム"} for c in codes],
        "daily_prices": daily,
        "screening_conditions": [
            {
                "id": "ck",
                "user_id": "u1",
                "strategy": "kiyohara",
                "is_active": True,
                "params": DEFAULT_PARAMS,
            },
            {
                "id": "ce",
                "user_id": "u1",
                "strategy": "endo",
                "is_active": True,
                "params": DEFAULT_PARAMS,
            },
        ],
    }


def test_runは候補を保存し件数を出す(capsys):
    """ユニバース件数、除外理由ごと、戦略ごとの候補数、遠藤流の過熱で外れた件数を出す。"""
    db = FakeSupabase(_tables())
    assert run.run(db, DATE) == 0
    out = capsys.readouterr().out
    assert "ユニバース: 2 件" in out
    assert "除外（market_cap）: 1 件" in out
    assert "候補（kiyohara）: 2 件" in out
    assert "候補（endo）: 1 件" in out
    assert "遠藤流で過熱のため外れた: 1 件" in out
    by = {(r["strategy"], r["code"]): r for r in cands(db)}
    assert by[("endo", "A")]["condition_id"] == "ce"
    assert by[("kiyohara", "A")]["condition_id"] == "ck"
    run.run(db, DATE)
    assert len(cands(db)) == 3


def test_ユーザーが1人でなければ人数だけ出して終了コード1(capsys):
    """ユーザーが 0 人や 2 人以上のときは、人数だけを出して 1 で止め、何も保存しない。"""
    db = FakeSupabase(_tables(), users=("u1", "u2"))
    assert run.run(db, DATE) == 1
    err = capsys.readouterr().err
    assert "2" in err and "u1" not in err
    assert cands(db) == []
