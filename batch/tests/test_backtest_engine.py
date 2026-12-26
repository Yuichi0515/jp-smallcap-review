"""過去検証の計算（issue #239）の単体テスト。"""

from __future__ import annotations

import pytest

from jpsc.backtest.engine import run_backtest, split_periods


def _row(code: str) -> dict:
    """遠藤流・清原流の両方の候補になる行。"""
    return {
        "code": code,
        "market": "グロース",
        "market_cap": 5e9,
        "close": 1000,
        "avg_turnover_20d": 5e7,
        "price_days": 100,
        "pbr": 1.0,
        "psr": 1.0,
        "growth_rate": 0.5,
        "op_growth": 0.3,
        "temperature": "普通",
        "net_cash_ratio": 0.8,
        "dividend_yield": 0.02,
        "flags": [],
    }


def _setup(n_days: int = 25):
    dates = [f"d{i:02d}" for i in range(n_days)]
    days = [(d, [_row("1111"), _row("2222")] if i == 0 else []) for i, d in enumerate(dates)]
    return dates, days


def test_例_5日の平均リターン_勝率_超過リターン():
    """1,000 円で +10% と -10% の 2 件、TOPIX 2,000→2,020 → 0.0 / 0.5 / -0.01。"""
    dates, days = _setup()
    closes = {
        "1111": {d: 1000 for d in dates} | {dates[5]: 1100},
        "2222": {d: 1000 for d in dates} | {dates[5]: 900},
    }
    topix = {d: 2000 for d in dates} | {dates[5]: 2020}
    r = run_backtest(days, None, "endo", closes, topix)["horizons"][5]
    assert r["count"] == 2
    assert r["avg_return"] == pytest.approx(0.0)
    assert r["win_rate"] == 0.5
    assert r["avg_excess"] == pytest.approx(-0.01)
    assert r["avg_max_drawdown"] is None


def test_全体の集計_候補日数と銘柄数():
    """candidate_days は候補が 1 件以上の日数、unique_codes は銘柄数。"""
    _, days = _setup()
    out = run_backtest(days, None, "endo", {}, {})
    assert out["candidate_days"] == 1
    assert out["unique_codes"] == 2


def test_戦略は_kiyohara_か_endo():
    """kiyohara でも候補を使う。不明な戦略は ValueError。"""
    _, days = _setup()
    assert run_backtest(days, None, "kiyohara", {}, {})["unique_codes"] == 2
    with pytest.raises(ValueError):
        run_backtest(days, None, "other", {}, {})


def test_N営業日後の終値が無い候補は集計から外す():
    """1111 は 10 日後の終値が無い。2222 だけ数える。"""
    dates, days = _setup()
    closes = {
        "1111": {d: 1000 for d in dates if d != dates[10]},
        "2222": {d: 1100 if d == dates[10] else 1000 for d in dates},
    }
    r = run_backtest(days, None, "endo", closes, {})["horizons"]
    assert r[10]["count"] == 1
    assert r[10]["avg_return"] == pytest.approx(0.1)
    assert r[5]["count"] == 2


def test_最大下落は翌営業日から20営業日後までの最安値():
    """最安値 800 → -0.2。0 より大きければ 0。21 日後以降は見ない。"""
    dates, days = _setup()
    closes = {
        "1111": {d: 1000 for d in dates} | {dates[3]: 800, dates[21]: 100},
        "2222": {d: 1000 for d in dates} | {dates[1]: 1200},
    }
    r = run_backtest(days, None, "endo", closes, {})["horizons"][20]
    assert r["worst_max_drawdown"] == pytest.approx(-0.2)
    assert r["avg_max_drawdown"] == pytest.approx(-0.1)


def test_TOPIXが無い日は超過リターンを平均から外す():
    """TOPIX が無ければ avg_excess は null、リターンは数える。"""
    dates, days = _setup()
    closes = {c: {d: 1000 for d in dates} for c in ("1111", "2222")}
    r = run_backtest(days, None, "endo", closes, {})["horizons"][5]
    assert r["count"] == 2
    assert r["avg_excess"] is None


def test_件数0なら平均はnull():
    """候補が無いとき、平均と勝率は null で count は 0。"""
    r = run_backtest([("d0", [])], None, "endo", {}, {})["horizons"][5]
    assert r["count"] == 0
    assert r["avg_return"] is None
    assert r["win_rate"] is None
    assert r["worst_max_drawdown"] is None


def test_期間を前半と後半に営業日数で半分に分ける():
    """奇数なら前半を 1 日多くする。範囲外の日は含めない。"""
    days = ["01", "02", "03", "04", "05", "06", "07"]
    assert split_periods(days, "02", "06") == (["02", "03", "04"], ["05", "06"])
    assert split_periods(days, "01", "04") == (["01", "02"], ["03", "04"])


def test_calendarがあれば期間の後の営業日でN営業日後を数える():
    """期間は 3 日だけ。calendar に後の営業日があれば、初日の候補も 20 営業日後まで数える。"""
    dates, _ = _setup(25)
    days = [(dates[0], [_row("1111")]), (dates[1], []), (dates[2], [])]
    closes = {"1111": {d: 1000 for d in dates} | {dates[20]: 1200}}
    without = run_backtest(days, None, "endo", closes, {})["horizons"]
    assert without[20]["count"] == 0
    with_cal = run_backtest(days, None, "endo", closes, {}, dates)["horizons"]
    assert with_cal[20]["count"] == 1
    assert with_cal[20]["avg_return"] == pytest.approx(0.2)
    assert with_cal[5]["count"] == 1
    # 最大下落も期間の後の 20 営業日で数える
    assert with_cal[20]["avg_max_drawdown"] == pytest.approx(0.0)


def _stub_merged(monkeypatch, codes):
    """screen_merged を、指定の銘柄を候補にするだけの代役に差し替える。"""
    from types import SimpleNamespace

    from jpsc.screening.rules import Candidate

    monkeypatch.setattr(
        "jpsc.backtest.engine.screen_merged",
        lambda rows, params: SimpleNamespace(merged=[Candidate(c, 0.0, []) for c in codes if rows]),
    )


def test_mergedのとき各営業日にscreen_mergedの候補を使う(monkeypatch):
    """strategy が merged のとき screen_merged の候補でリターンを集計する。"""
    dates, days = _setup()
    _stub_merged(monkeypatch, ["1111"])
    closes = {"1111": {d: 1000 for d in dates} | {dates[5]: 1100}}
    topix = {d: 2000 for d in dates}
    r = run_backtest(days, None, "merged", closes, topix)
    assert r["unique_codes"] == 1
    assert r["horizons"][5]["avg_return"] == pytest.approx(0.1)


def test_例_ユニバース平均との超過リターンは0_08(monkeypatch):
    """候補 +10%、ユニバース 3 銘柄が +10%・0%・-4%（平均 +2%）なら avg_excess_universe は 0.08。"""
    dates, days = _setup()
    _stub_merged(monkeypatch, ["1111"])
    flat = {d: 100 for d in dates}
    closes = {"1111": {d: 1000 for d in dates} | {dates[5]: 1100}}
    universe = {
        "a": flat | {dates[5]: 110},
        "b": flat,
        "c": flat | {dates[5]: 96},
    }
    topix = {d: 2000 for d in dates}
    r = run_backtest(days, None, "merged", closes, topix, universe_closes=universe)
    assert r["horizons"][5]["avg_excess_universe"] == pytest.approx(0.08)


def test_universe_closesを渡さないとavg_excess_universeはnull():
    """universe_closes を省くと avg_excess_universe は None。"""
    dates, days = _setup()
    closes = {"1111": {d: 1000 for d in dates}, "2222": {d: 1000 for d in dates}}
    topix = {d: 2000 for d in dates}
    r = run_backtest(days, None, "endo", closes, topix)
    assert r["horizons"][5]["avg_excess_universe"] is None


def test_N日後の終値が無い銘柄は平均に入れず_1銘柄も無ければ候補を外す(monkeypatch):
    """終値の無い銘柄は平均から除く。全銘柄に無ければ avg_excess_universe は None。"""
    dates, days = _setup()
    _stub_merged(monkeypatch, ["1111"])
    closes = {"1111": {d: 1000 for d in dates} | {dates[5]: 1100}}
    topix = {d: 2000 for d in dates}
    flat = {d: 100 for d in dates}
    universe = {"a": flat | {dates[5]: 110}, "b": {dates[0]: 100}}
    r = run_backtest(days, None, "merged", closes, topix, universe_closes=universe)
    assert r["horizons"][5]["avg_excess_universe"] == pytest.approx(0.0)
    r = run_backtest(days, None, "merged", closes, topix, universe_closes={"b": {dates[0]: 100}})
    assert r["horizons"][5]["avg_excess_universe"] is None


def test_例_集合に入る銘柄だけで平均する(monkeypatch):
    """候補 +10%、集合の 2 銘柄が +10%・0%、集合外の 1 銘柄が -40% なら avg_excess_universe は 0.05。"""
    dates, days = _setup()
    _stub_merged(monkeypatch, ["1111"])
    flat = {d: 100 for d in dates}
    closes = {"1111": {d: 1000 for d in dates} | {dates[5]: 1100}}
    universe = {"a": flat | {dates[5]: 110}, "b": flat, "out": flat | {dates[5]: 60}}
    topix = {d: 2000 for d in dates}
    r = run_backtest(
        days,
        None,
        "merged",
        closes,
        topix,
        universe_closes=universe,
        universe_members={dates[0]: {"a", "b"}},
    )
    assert r["horizons"][5]["avg_excess_universe"] == pytest.approx(0.05)


def test_N営業日後に集合から外れた銘柄も終値があれば平均に入れる(monkeypatch):
    """集合は候補日で決める。後日の集合に入っていない銘柄でも、候補日の集合にいれば平均に入る。"""
    dates, days = _setup()
    _stub_merged(monkeypatch, ["1111"])
    flat = {d: 100 for d in dates}
    closes = {"1111": {d: 1000 for d in dates} | {dates[5]: 1100}}
    universe = {"a": flat | {dates[5]: 110}, "b": flat | {dates[5]: 130}}
    topix = {d: 2000 for d in dates}
    members = {dates[0]: {"a", "b"}, dates[5]: {"a"}}
    r = run_backtest(
        days,
        None,
        "merged",
        closes,
        topix,
        universe_closes=universe,
        universe_members=members,
    )
    # 平均 (+10% + 30%) / 2 = +20%、候補 +10% との差は -0.10
    assert r["horizons"][5]["avg_excess_universe"] == pytest.approx(-0.10)


def test_universe_membersを渡さないと全銘柄で平均する(monkeypatch):
    """universe_members を省いた結果は従来どおり（全銘柄の平均）。"""
    dates, days = _setup()
    _stub_merged(monkeypatch, ["1111"])
    flat = {d: 100 for d in dates}
    closes = {"1111": {d: 1000 for d in dates} | {dates[5]: 1100}}
    universe = {"a": flat | {dates[5]: 110}, "b": flat | {dates[5]: 90}}
    topix = {d: 2000 for d in dates}
    r = run_backtest(days, None, "merged", closes, topix, universe_closes=universe)
    assert r["horizons"][5]["avg_excess_universe"] == pytest.approx(0.1)
