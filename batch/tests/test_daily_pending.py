"""取りこぼした営業日を追いかける処理のテスト（#137。J-Quants と Supabase は偽物）。"""

import datetime as dt
import sys
import types

import pytest

from jpsc import daily

JST = daily.JST
DAYS = ["2026-12-11", "2026-12-14", "2026-12-15"]
NOW = dt.datetime(2026, 12, 15, 18, 0, tzinfo=JST)


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    monkeypatch.setattr(daily.time, "sleep", lambda _s: None)


def test_最新の日_light():
    """受け入れ条件: light は 17:00 以降なら今日、17:00 より前なら前日"""
    assert (
        daily.latest_available_date("light", dt.datetime(2026, 12, 15, 17, 0, tzinfo=JST))
        == "2026-12-15"
    )
    assert (
        daily.latest_available_date("light", dt.datetime(2026, 12, 16, 15, 3, tzinfo=JST))
        == "2026-12-15"
    )


def test_最新の日_free():
    """受け入れ条件: free は今日の 84 日前"""
    now = dt.datetime(2026, 12, 15, 15, 0, tzinfo=JST)
    assert daily.latest_available_date("free", now) == "2026-09-22"


class FakeTable:
    def __init__(self, rows):
        self.rows = rows

    def select(self, *_a):
        return self

    def order(self, *_a, **_k):
        return self

    def limit(self, *_a):
        return self

    def execute(self):
        return types.SimpleNamespace(data=self.rows)


class FakeSupabase:
    def __init__(self, rows):
        self.rows = rows

    def table(self, _name):
        return FakeTable(self.rows)


def test_最新の指標の日():
    """受け入れ条件: metrics_daily の metric_date の最大値。無ければ None"""
    assert daily.latest_metric_date(FakeSupabase([{"metric_date": "2026-12-11"}])) == "2026-12-11"
    assert daily.latest_metric_date(FakeSupabase([])) is None


def test_未処理の営業日を古い順に返す():
    """受け入れ条件: last_done より後で latest 以下の営業日を古い順に返す"""
    assert daily.pending_dates(DAYS, "2026-12-11", "2026-12-15") == ["2026-12-14", "2026-12-15"]


def test_処理済みなら空():
    """受け入れ条件: last_done=latest のとき []"""
    assert daily.pending_dates(DAYS, "2026-12-15", "2026-12-15") == []


def test_初回は最後の営業日だけ():
    """受け入れ条件: last_done が None なら latest 以下の最後の営業日 1 日だけ"""
    assert daily.pending_dates(DAYS, None, "2026-12-14") == ["2026-12-14"]


def patch_pending(monkeypatch, days, last_done, fins, stks):
    monkeypatch.setattr(daily, "latest_metric_date", lambda _s: last_done)
    monkeypatch.setattr(daily.prices, "business_days", lambda *_a: days)
    monkeypatch.setattr(daily.stocks, "ingest_stocks", lambda _j, _s, d: stks.append(d) or 1)
    monkeypatch.setattr(daily.prices, "known_codes", lambda _s: {"1111"})
    monkeypatch.setattr(daily.prices, "ingest_day", lambda *_a: 1)
    monkeypatch.setattr(daily.financials, "ingest_day", lambda _j, _s, d, _c: fins.append(d) or 1)
    monkeypatch.setattr(daily, "compute_and_save", lambda _s, code, _d: {"code": code})


def test_省略時は未処理の日を古い順に処理し銘柄は最後だけ(monkeypatch, capsys):
    """受け入れ条件: --date 省略時は各日を古い順に処理し、銘柄一覧は最後の日だけ。
    決算は前営業日の分も取り込み直す"""
    fins, stks = [], []
    patch_pending(monkeypatch, DAYS, "2026-12-11", fins, stks)
    assert daily.run_pending(object(), object(), "light", NOW) == 0
    assert stks == ["2026-12-15"]
    assert fins == ["2026-12-14", "2026-12-11", "2026-12-15", "2026-12-14"]
    assert "対象日: 2026-12-14" in capsys.readouterr().out


def test_処理済みなら処理せず終了コード0(monkeypatch, capsys):
    """受け入れ条件: 処理する日が 0 日なら「処理済みのため処理しません」で 0"""
    fins, stks = [], []
    patch_pending(monkeypatch, DAYS, "2026-12-15", fins, stks)
    assert daily.run_pending(object(), object(), "light", NOW) == 0
    assert "処理済みのため処理しません" in capsys.readouterr().out
    assert fins == [] and stks == []


def test_6営業日以上の取りこぼしは何もせず終了コード1(monkeypatch, capsys):
    """受け入れ条件: 6 営業日以上あるときは何もせず案内を出して 1"""
    days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"]
    fins, stks = [], []
    patch_pending(monkeypatch, days, "2026-11-30", fins, stks)
    now = dt.datetime(2026, 12, 8, 18, 0, tzinfo=JST)
    assert daily.run_pending(object(), object(), "light", now) == 1
    err = capsys.readouterr().err
    assert "取りこぼしが 6 営業日以上あります（2026-12-01〜2026-12-08）" in err
    assert "docs/runbook.md の「取りこぼしが多い」" in err
    assert fins == [] and stks == []


def test_日付指定はその日だけ処理し前営業日の決算も取り込み直す(monkeypatch):
    """受け入れ条件: --date 指定はその日 1 日だけ処理し、決算は前営業日の分も取り込む"""
    fins, stks = [], []
    patch_pending(monkeypatch, DAYS, None, fins, stks)
    assert daily.run(object(), object(), "2026-12-14") == 0
    assert stks == ["2026-12-14"]
    assert fins == ["2026-12-14", "2026-12-11"]


def test_最新の指標の日を出力して終了(monkeypatch, capsys):
    """受け入れ条件: --print-latest-metric-date は 1 行で出して終了。無ければ空行"""
    monkeypatch.setenv("SUPABASE_URL", "http://x")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "k")
    fake = types.SimpleNamespace(create_client=lambda *_a: object())
    monkeypatch.setitem(sys.modules, "supabase", fake)
    for value, expected in [("2026-12-11", "2026-12-11\n"), (None, "\n")]:
        monkeypatch.setattr(daily, "latest_metric_date", lambda _s, v=value: v)
        assert daily.main(["--print-latest-metric-date"]) == 0
        assert capsys.readouterr().out == expected
