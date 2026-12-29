"""metrics.compute のテスト（Supabase はモック）。"""

import pytest

from jpsc.metrics import compute

DATE = "2026-08-10"


class Result:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters = []
        self.order_key = None
        self.desc = False
        self.rng = None
        self.lim = None
        self.upserted = None

    def select(self, cols):
        return self

    def eq(self, k, v):
        self.filters.append((k, "eq", v))
        return self

    def lte(self, k, v):
        self.filters.append((k, "lte", v))
        return self

    def order(self, k, desc=False):
        self.order_key, self.desc = k, desc
        return self

    def range(self, a, b):
        self.rng = (a, b)
        self.db.ranges.append((self.name, a, b))
        return self

    def limit(self, n):
        self.lim = n
        return self

    def upsert(self, row, on_conflict):
        self.upserted = (row, on_conflict)
        return self

    def execute(self):
        if self.upserted:
            self.db.upserts.append(self.upserted)
            return Result(None)
        rows = list(self.db.tables.get(self.name, []))
        for k, op, v in self.filters:
            rows = [r for r in rows if (r[k] == v if op == "eq" else r[k] <= v)]
        if self.order_key:
            rows.sort(key=lambda r: r[self.order_key], reverse=self.desc)
        if self.rng:
            rows = rows[self.rng[0] : self.rng[1] + 1]
        if self.lim is not None:
            rows = rows[: self.lim]
        return Result(rows)


class FakeSupabase:
    def __init__(self, prices=(), fins=()):
        self.tables = {"daily_prices": list(prices), "financial_statements": list(fins)}
        self.upserts = []
        self.ranges = []

    def table(self, name):
        return FakeQuery(self, name)


def make_prices(n, last=DATE, close=1000, code="13010"):
    """last を最終日とする n 日分の日足（過去の日付は連番の年で代用）。"""
    rows = []
    for i in range(n):
        d = last if i == n - 1 else f"{1000 + i:04d}-01-01"
        rows.append(
            {
                "code": code,
                "trade_date": d,
                "close": close,
                "volume": 1000,
                "turnover": 1_000_000,
            }
        )
    return rows


def fin(disclosed, period="FY", **kw):
    base = {
        "code": "13010",
        "disclosed_date": disclosed,
        "period_type": period,
        "shares_outstanding": 1_000_000,
        "total_assets": 5000,
        "sales": 1000,
        "net_profit": 100,
    }
    base.update(kw)
    return base


def test_upsert_with_code_and_date_key():
    """対象日の終値と決算で計算し、(code, metric_date) で upsert される。"""
    db = FakeSupabase(
        make_prices(30),
        [fin("2026-05-01"), fin("2025-05-01", sales=800), fin("2026-08-01", "1Q")],
    )
    row = compute.compute_and_save(db, "13010", DATE, max_market_cap=10**12)
    assert db.upserts == [(row, "code,metric_date")]
    assert row["code"] == "13010" and row["metric_date"] == DATE
    assert row["market_cap"] == 1_000_000 * 1000
    assert row["growth_rate"] == pytest.approx(0.25)  # FY の新しい 2 つ
    assert row["per"] == pytest.approx(1_000_000_000 / 100)
    assert row["ma_gap_25d"] == pytest.approx(0.0)
    assert row["avg_turnover_20d"] == 1_000_000


def test_ignores_financials_disclosed_after_date():
    """その日より後に開示された決算は使わない。"""
    db = FakeSupabase(
        make_prices(30),
        [fin("2026-05-01", net_profit=100), fin("2026-09-01", net_profit=1)],
    )
    row = compute.compute_and_save(db, "13010", DATE, max_market_cap=10**12)
    assert row["per"] == pytest.approx(1_000_000_000 / 100)


def test_skips_when_market_cap_at_or_above_limit():
    """時価総額が上限以上の銘柄は metrics_daily に書かない。"""
    db = FakeSupabase(make_prices(30), [fin("2026-05-01")])
    assert compute.compute_and_save(db, "13010", DATE, max_market_cap=1_000_000_000) is None
    assert db.upserts == []
    assert compute.compute_and_save(db, "13010", DATE, max_market_cap=1_000_000_001) is not None


def test_max_market_cap_env(monkeypatch):
    """METRICS_MAX_MARKET_CAP で上限を変えられ、省略時は 300 億円。"""
    assert compute.max_market_cap_from_env({}) == 30_000_000_000
    assert compute.max_market_cap_from_env({"METRICS_MAX_MARKET_CAP": "5000"}) == 5000
    monkeypatch.setenv("METRICS_MAX_MARKET_CAP", "1000000000")
    db = FakeSupabase(make_prices(30), [fin("2026-05-01")])
    assert compute.compute_and_save(db, "13010", DATE) is None


def test_reads_250_days_with_paging():
    """直近 250 営業日の日足を、ページングして読む。"""
    db = FakeSupabase(make_prices(300))
    rows = compute.fetch_prices(db, "13010", DATE, page_size=100)
    assert len(rows) == 250
    assert db.ranges == [
        ("daily_prices", 0, 99),
        ("daily_prices", 100, 199),
        ("daily_prices", 200, 249),
    ]
    assert rows[-1]["trade_date"] == DATE
    assert [r["trade_date"] for r in rows] == sorted(r["trade_date"] for r in rows)


def test_missing_data_saves_nulls_without_error():
    """日足も決算も無い銘柄は、計算できない項目を null にして保存し、例外にならない。"""
    db = FakeSupabase()
    row = compute.compute_and_save(db, "13010", DATE, max_market_cap=10**12)
    assert len(db.upserts) == 1
    for key in ("market_cap", "per", "pbr", "ma_gap_25d", "position_52w", "avg_turnover_20d"):
        assert row[key] is None
    assert row["flags"] == []


def test_prices_only_still_saves():
    """決算が無くても、日足から出る項目は保存される。"""
    db = FakeSupabase(make_prices(30))
    row = compute.compute_and_save(db, "13010", DATE, max_market_cap=10**12)
    assert row["market_cap"] is None and row["per"] is None
    assert row["avg_turnover_20d"] == 1_000_000
