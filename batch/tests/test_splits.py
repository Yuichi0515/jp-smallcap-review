"""株式分割・併合の調整のテスト。期待値は tests/expected/m1_stock_split.json（変更しない）。"""

import datetime as dt
import json
from pathlib import Path

import pytest

from jpsc import metrics_backfill as bf
from jpsc.metrics import compute

_PATH = Path(__file__).parent / "expected" / "m1_stock_split.json"
_CASES = json.loads(_PATH.read_text(encoding="utf-8"))["cases"]
CODE = "13010"


def _prices(days, metric_date):
    """[日数, 終値, 出来高] の並びを、metric_date で終わる連続した日付の日足にする。"""
    flat = [(c, v) for n, c, v in days for _ in range(n)]
    last = dt.date.fromisoformat(metric_date)
    return [
        {
            "code": CODE,
            "trade_date": (last - dt.timedelta(days=len(flat) - 1 - i)).isoformat(),
            "close": c,
            "volume": v,
            "turnover": 1_000_000,
        }
        for i, (c, v) in enumerate(flat)
    ]


class FakeQuery:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.rows = [dict(r) for r in db.tables.get(name, [])]
        self.new = None

    def select(self, _cols):
        return self

    def eq(self, k, v):
        self.rows = [r for r in self.rows if r[k] == v]
        return self

    def lte(self, k, v):
        self.rows = [r for r in self.rows if r[k] <= v]
        return self

    def order(self, k, desc=False):
        self.rows.sort(key=lambda r: r[k], reverse=desc)
        return self

    def range(self, a, b):
        self.rows = self.rows[a : b + 1]
        return self

    def limit(self, n):
        self.rows = self.rows[:n]
        return self

    def upsert(self, rows, on_conflict):
        self.new = [rows] if isinstance(rows, dict) else rows
        return self

    def execute(self):
        if self.new is not None:
            self.db.tables.setdefault(self.name, []).extend(self.new)
            self.rows = self.new
        return type("R", (), {"data": self.rows})()


class FakeSupabase:
    def __init__(self, case, codes=(CODE,)):
        inp = case["input"]
        self.tables = {
            "stocks": [{"code": c} for c in codes],
            "daily_prices": _prices(inp["days"], inp["metric_date"]),
            "financial_statements": [dict(d, code=CODE) for d in inp["disclosures"]],
            "stock_splits": [dict(s, code=CODE) for s in inp["splits"]],
        }

    def table(self, name):
        return FakeQuery(self, name)


def _check(row, expected):
    names = {"nc_ratio_ultimate": "net_cash_ratio"}
    for key, exp in expected.items():
        assert row[names.get(key, key)] == pytest.approx(exp, abs=1e-6), key


@pytest.mark.parametrize("case", _CASES, ids=[c["name"][:1] for c in _CASES])
def test_日次と過去分の計算が期待値と一致する(case):
    day = case["input"]["metric_date"]
    _check(compute.compute_and_save(FakeSupabase(case), CODE, day, 10**12), case["expected"])

    db = FakeSupabase(case)
    assert bf.backfill(db, day, day, 10**12) == 0
    _check(db.tables["metrics_daily"][0], case["expected"])


def test_分割の前の日の指標は変わらない():
    """A の権利落ちの前日は、分割前の株数 750,000 × 2,000 円のまま"""
    row = compute.compute_and_save(FakeSupabase(_CASES[0]), CODE, "2026-12-28", 10**12)
    assert row["market_cap"] == 1_500_000_000
    assert row["dividend_yield"] == pytest.approx(0.02)


def test_split_codes_onlyは分割のある銘柄だけ計算し上限以上でも既存の行は直す():
    case, day = _CASES[0], _CASES[0]["input"]["metric_date"]
    db = FakeSupabase(case, codes=(CODE, "99990"))
    db.tables["metrics_daily"] = [{"code": CODE, "metric_date": day, "market_cap": 390_000_000}]
    assert bf.backfill(db, "2026-12-29", day, 1_000_000_000, split_codes_only=True) == 0
    added = db.tables["metrics_daily"][1:]
    # 12/29 は既存の行が無く上限（10 億円）以上なので書かない。12/30 は正しい値で上書きする
    assert [(r["code"], r["metric_date"]) for r in added] == [(CODE, day)]
    assert added[0]["market_cap"] == 1_560_000_000
