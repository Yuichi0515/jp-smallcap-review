"""prune_prices のテスト（Supabase はモック）。"""

import datetime as dt

import pytest

from jpsc import prune_prices as pp


class Result:
    def __init__(self, data, count=None):
        self.data, self.count = data, count


class FakeQuery:
    def __init__(self, db):
        self.db, self.filters, self.asc, self.lim = db, [], None, None
        self.deleting, self.counting = False, False

    def select(self, cols, count=None):
        self.counting = count == "exact"
        return self

    def delete(self):
        self.deleting = True
        return self

    def eq(self, k, v):
        self.filters.append((k, "eq", v))
        return self

    def lt(self, k, v):
        self.filters.append((k, "lt", v))
        return self

    def order(self, k, desc=False):
        self.asc = not desc
        return self

    def limit(self, n):
        self.lim = n
        return self

    def _match(self, r):
        return all(r[k] == v if op == "eq" else r[k] < v for k, op, v in self.filters)

    def execute(self):
        rows = [r for r in self.db.rows if self._match(r)]
        if self.deleting:
            self.db.rows = [r for r in self.db.rows if not self._match(r)]
            self.db.deletes += 1
            return Result(None)
        count = len(rows) if self.counting else None
        if self.asc is not None:
            rows.sort(key=lambda r: r["trade_date"])
        if self.lim is not None:
            rows = rows[: self.lim]
        return Result(rows, count)


class FakeSupabase:
    def __init__(self, dates, codes=("A", "B")):
        self.rows = [{"code": c, "trade_date": d} for d in dates for c in codes]
        self.deletes = 0

    def table(self, name):
        assert name == "daily_prices"
        return FakeQuery(self)


DATES = ["2025-10-30", "2025-10-31", "2025-11-04", "2026-12-29"]


def test_cutoff_is_month_start_13_months_back():
    assert pp.cutoff_date(dt.date(2026, 12, 30)) == dt.date(2025, 11, 1)
    assert pp.cutoff_date(dt.date(2027, 1, 1)) == dt.date(2025, 12, 1)
    assert pp.cutoff_date(dt.date(2027, 2, 2), 14) == dt.date(2025, 12, 1)


def test_cutoff_refuses_too_few_months():
    with pytest.raises(ValueError):
        pp.cutoff_date(dt.date(2026, 12, 30), 12)


def test_prune_deletes_only_older_days_one_by_one():
    db = FakeSupabase(DATES)
    days = pp.prune(db, dt.date(2025, 11, 1), sleep=lambda s: None)
    assert days == 2
    assert db.deletes == 2
    assert sorted({r["trade_date"] for r in db.rows}) == ["2025-11-04", "2026-12-29"]
    assert len(db.rows) == 4


def test_dry_run_keeps_everything():
    db = FakeSupabase(DATES)
    assert pp.prune(db, dt.date(2025, 11, 1), dry_run=True, sleep=lambda s: None) == 0
    assert db.deletes == 0
    assert len(db.rows) == 8


def test_nothing_to_delete():
    db = FakeSupabase(["2026-12-29"])
    assert pp.prune(db, dt.date(2025, 11, 1), sleep=lambda s: None) == 0
    assert db.deletes == 0
