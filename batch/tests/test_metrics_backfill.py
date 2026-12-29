"""metrics_backfill のテスト（Supabase はモック）。"""

import datetime as dt

import pytest

from jpsc import metrics_backfill as bf
from jpsc.metrics import compute

CODE = "13010"
END = dt.date(2026, 8, 10)
BIG = 10**12


class Result:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.order_key, self.desc = [], None, False
        self.rng, self.lim, self.upserted = None, None, None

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
        self.db.reads[self.name] = self.db.reads.get(self.name, 0) + 1
        return self

    def limit(self, n):
        self.lim = n
        return self

    def upsert(self, rows, on_conflict):
        self.upserted = (rows, on_conflict)
        return self

    def execute(self):
        if self.upserted:
            rows, key = self.upserted
            store = self.db.saved.setdefault(self.name, {})
            for r in [rows] if isinstance(rows, dict) else rows:
                store[tuple(r[k] for k in key.split(","))] = r
            self.db.upsert_sizes.append(len(rows))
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
    def __init__(self, prices=(), fins=(), codes=(CODE,)):
        self.tables = {
            "daily_prices": list(prices),
            "financial_statements": list(fins),
            "stocks": [{"code": c} for c in codes],
        }
        self.saved, self.reads, self.upsert_sizes = {}, {}, []

    def table(self, name):
        return FakeQuery(self, name)


def make_prices(n, code=CODE):
    """END を最終日とする n 日分の連続した日付の日足。終値は日ごとに変える。"""
    rows = []
    for i in range(n):
        d = END - dt.timedelta(days=n - 1 - i)
        rows.append(
            {
                "code": code,
                "trade_date": d.isoformat(),
                "close": 1000 + i,
                "volume": 1000 + i * 3,
                "turnover": 1_000_000 + i,
            }
        )
    return rows


def fin(disclosed, period="FY", **kw):
    base = {
        "code": CODE,
        "disclosed_date": disclosed,
        "period_type": period,
        "shares_outstanding": 1_000_000,
        "total_assets": 5000,
        "sales": 1000,
        "net_profit": 100,
    }
    base.update(kw)
    return base


FINS = [
    fin("2025-05-01", sales=800),
    fin("2026-05-01", sales=1000),
    fin("2026-08-08", "FY", net_profit=50),
]
START = (END - dt.timedelta(days=4)).isoformat()


def test_five_days_match_compute_and_save_per_day():
    """日足 300 本・決算 3 件で期間 5 営業日なら 5 行ができ、1 日ずつの計算と同じ値になる。"""
    db = FakeSupabase(make_prices(300), FINS)
    assert bf.backfill(db, START, END.isoformat(), BIG) == 0
    rows = db.saved["metrics_daily"]
    assert len(rows) == 5
    for i in range(5):
        d = (END - dt.timedelta(days=i)).isoformat()
        ref_db = FakeSupabase(make_prices(300), FINS)
        expected = compute.compute_and_save(ref_db, CODE, d, BIG)
        assert rows[(CODE, d)] == expected


def test_financials_disclosed_later_are_not_used_earlier():
    """開示日より前の日の行には、その開示が使われない。"""
    db = FakeSupabase(make_prices(300), FINS)
    bf.backfill(db, START, END.isoformat(), BIG)
    rows = db.saved["metrics_daily"]
    before = rows[(CODE, (END - dt.timedelta(days=3)).isoformat())]  # 2026-08-07
    after = rows[(CODE, (END - dt.timedelta(days=2)).isoformat())]  # 2026-08-08
    # 純利益 50 の FY は 08-08 の開示。前日までは純利益 100 の FY で PER を出す
    assert before["per"] == pytest.approx(before["market_cap"] / 100)
    assert after["per"] == pytest.approx(after["market_cap"] / 50)


def test_pick_financials_same_as_fetch_financials():
    """最新の開示 1 件と FY の新しい 2 件を選ぶ（fetch_financials と同じ）。"""
    db = FakeSupabase(fins=FINS)
    for d in ("2025-04-30", "2026-05-01", "2026-08-10"):
        expected = compute.fetch_financials(db, CODE, d)
        assert bf.pick_financials(bf.read_financials(db, CODE), d) == expected


def test_skips_rows_at_or_above_market_cap_limit():
    """時価総額が上限以上の行は保存しない。"""
    db = FakeSupabase(make_prices(300), FINS)
    bf.backfill(db, START, END.isoformat(), 1)
    assert "metrics_daily" not in db.saved


def test_rerun_does_not_add_rows():
    """2 回動かしても行は増えない。"""
    db = FakeSupabase(make_prices(300), FINS)
    bf.backfill(db, START, END.isoformat(), BIG)
    bf.backfill(db, START, END.isoformat(), BIG)
    assert len(db.saved["metrics_daily"]) == 5


def test_upsert_in_chunks_of_500():
    """行は 500 件ずつ upsert する。"""
    db = FakeSupabase()
    rows = [{"code": CODE, "metric_date": f"{i:04d}"} for i in range(1200)]
    bf._save(db, rows)
    assert db.upsert_sizes == [500, 500, 200]


def test_reads_prices_from_250_days_before_start_with_paging():
    """開始日の 250 営業日前から終了日までを、ページングして読む。"""
    db = FakeSupabase(make_prices(600))
    rows = bf.read_prices(db, CODE, START, END.isoformat(), page_size=100)
    assert rows[-1]["trade_date"] == END.isoformat()
    assert sum(r["trade_date"] < START for r in rows) >= 250
    assert len(rows) < 600
    assert db.reads["daily_prices"] == 3


def test_reads_financials_once_per_code():
    """決算は銘柄ごとに全件を 1 回読む。"""
    db = FakeSupabase(make_prices(300), FINS)
    bf.backfill(db, START, END.isoformat(), BIG)
    assert db.reads["financial_statements"] == 1


def test_failed_code_is_skipped_and_exit_code_is_1(monkeypatch, capsys):
    """通信エラーは 3 回試し、だめなら銘柄コードと型名だけ出して飛ばし、終了コード 1 にする。"""
    monkeypatch.setattr(bf.time, "sleep", lambda s: None)
    db = FakeSupabase(make_prices(300), FINS, codes=("13010", "99990"))
    calls = []
    original = bf._rows_for_code

    def flaky(supabase, code, *a):
        calls.append(code)
        if code == "13010":
            raise ConnectionError("secret detail")
        return original(supabase, code, *a)

    monkeypatch.setattr(bf, "_rows_for_code", flaky)
    assert bf.backfill(db, START, END.isoformat(), BIG) == 1
    assert calls.count("13010") == 3
    err = capsys.readouterr().err
    assert "13010" in err and "ConnectionError" in err and "secret detail" not in err
