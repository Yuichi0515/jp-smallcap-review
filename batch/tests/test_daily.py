"""daily のテスト（J-Quants と Supabase はモック）。"""

import datetime as dt

import pytest

from jpsc import daily

DATE = "2026-09-01"
SECRET = "SECRET-KEY-VALUE"


def patch_stages(monkeypatch, calls, holiday=False, fail=None, saved=(True, False)):
    def stage(name, value):
        def fn(*args, **kwargs):
            calls.append(name)
            if fail == name:
                raise RuntimeError(SECRET)
            return value

        return fn

    monkeypatch.setattr(daily.prices, "business_days", stage("calendar", [] if holiday else [DATE]))
    monkeypatch.setattr(daily.stocks, "ingest_stocks", stage("stocks", 10))
    monkeypatch.setattr(daily.prices, "known_codes", stage("codes", {"1111", "2222"}))
    monkeypatch.setattr(daily.prices, "ingest_day", stage("prices", 8))
    monkeypatch.setattr(daily.financials, "ingest_day", stage("financials", 3))
    results = iter(saved)

    def fake_compute(supabase, code, date):
        calls.append("metrics")
        if fail == "metrics":
            raise RuntimeError(SECRET)
        return {"code": code} if next(results) else None

    monkeypatch.setattr(daily, "compute_and_save", fake_compute)


def test_全段階を順に実行し件数を表示する(monkeypatch, capsys):
    """受け入れ条件: 銘柄、日足、決算の取り込みのあとに指標の計算と保存を行い、件数を 1 行ずつ表示する"""
    calls = []
    patch_stages(monkeypatch, calls)
    assert daily.run(object(), object(), DATE) == 0
    order = [c for c in calls if c != "codes"]
    assert order == ["calendar", "stocks", "prices", "financials", "metrics", "metrics"]
    out = capsys.readouterr().out.splitlines()
    assert "取り込み: 銘柄 10 件、日足 8 件、決算 3 件" in out
    assert "metrics_daily に 1 件を書きました" in out


def test_省略時の対象日はプランで決まる():
    """受け入れ条件: light は日本時間の今日、free は 84 日前"""
    now = dt.datetime(2026, 9, 1, 16, 0, tzinfo=dt.UTC)  # 日本時間では 9/2 1:00
    assert daily.default_date("light", now) == "2026-09-02"
    assert daily.default_date("free", now) == "2026-06-10"


def test_休場日は何もせず終了コード0(monkeypatch, capsys):
    """受け入れ条件: 休場日は取り込まず「休場日のため処理しません」と表示して 0 で終わる"""
    calls = []
    patch_stages(monkeypatch, calls, holiday=True)
    assert daily.run(object(), object(), DATE) == 0
    assert calls == ["calendar"]
    assert "休場日のため処理しません" in capsys.readouterr().out


@pytest.mark.parametrize(
    ("fail", "label"),
    [
        ("stocks", "銘柄一覧の取り込み"),
        ("prices", "日足の取り込み"),
        ("financials", "決算の取り込み"),
        ("metrics", "指標の計算と保存"),
    ],
)
def test_失敗した段階名を表示して終了コード1(monkeypatch, capsys, fail, label):
    """受け入れ条件: 失敗した段階の名前を表示して 1 で終わる。鍵の値は出さない"""
    calls = []
    patch_stages(monkeypatch, calls, fail=fail)
    assert daily.run(object(), object(), DATE) == 1
    cap = capsys.readouterr()
    assert label in cap.err
    assert SECRET not in cap.out + cap.err
