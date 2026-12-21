"""決算後の仮説の検証: 判定と通知の組み立て（#225）。"""

from __future__ import annotations

from jpsc.hypothesis_check import hypothesis_check_notifications, judge

OKU = 1e8


def _row(**kw):
    base = {
        "op_growth": 0.05,
        "forecast_op_before": 10 * OKU,
        "forecast_op_now": 12 * OKU,
        "price_start": 1000,
        "price_now": 1100,
    }
    base.update(kw)
    return base


def test_順調なら_on_track_で理由は空():
    """op_growth 0.05、予想 10 億円 → 12 億円、株価 1,000 円 → 1,100 円のとき on_track。"""
    assert judge(_row()) == ("on_track", [])


def test_営業減益は要注意():
    """op_growth が 0 未満 →「営業減益 -12.5%」。"""
    assert judge(_row(op_growth=-0.125)) == ("warning", ["営業減益 -12.5%"])


def test_営業利益の伸びがゼロなら要注意でない():
    assert judge(_row(op_growth=0))[0] == "on_track"


def test_下方修正は要注意():
    """forecast_op_now が forecast_op_before より小さい。"""
    assert judge(_row(forecast_op_now=8 * OKU)) == (
        "warning",
        ["会社予想の営業利益を下方修正（10.0 億円 → 8.0 億円）"],
    )


def test_株価下落は要注意():
    """price_now が price_start より 20% 以上低い。"""
    assert judge(_row(price_now=750)) == ("warning", ["仮説を立ててから株価 -25.0%"])


def test_株価ちょうど20パーセント下落は要注意で19パーセントは対象外():
    assert judge(_row(price_now=800))[0] == "warning"
    assert judge(_row(price_now=810))[0] == "on_track"


def test_null_の判定は飛ばす():
    """値が null の判定は飛ばす。"""
    row = _row(
        op_growth=None,
        forecast_op_before=None,
        forecast_op_now=8 * OKU,
        price_start=None,
        price_now=None,
    )
    assert judge(row) == ("on_track", [])


def test_複数の理由が並ぶ():
    verdict, reasons = judge(_row(op_growth=-0.1, forecast_op_now=8 * OKU, price_now=700))
    assert verdict == "warning"
    assert len(reasons) == 3


def _check(reasons, verdict, hid="h1"):
    return {
        "hypothesis_id": hid,
        "code": "1234",
        "disclosed_date": "2026-12-10",
        "verdict": verdict,
        "reasons": reasons,
    }


def test_通知_要注意():
    """type hypothesis_check、優先度 mid、タイトル、detail、dedupe_key。"""
    n = hypothesis_check_notifications([_check(["営業減益 -12.5%"], "warning")], {"1234": "テスト"})
    assert n == [
        {
            "type": "hypothesis_check",
            "priority": "mid",
            "code": "1234",
            "title": "テスト: 決算後の仮説の検証（要注意: 営業減益 -12.5%）",
            "body": None,
            "dedupe_key": "hypothesis_check:h1:2026-12-10",
            "detail": {"hypothesis_id": "h1", "verdict": "warning"},
        }
    ]


def test_通知_順調():
    n = hypothesis_check_notifications([_check([], "on_track")], {"1234": "テスト"})
    assert n[0]["title"] == "テスト: 決算後の仮説の検証（順調）"
    assert n[0]["detail"]["verdict"] == "on_track"


def test_通知_理由が複数なら読点でつなぐ():
    n = hypothesis_check_notifications([_check(["A", "B"], "warning")], {"1234": "テスト"})
    assert n[0]["title"] == "テスト: 決算後の仮説の検証（要注意: A、B）"


def test_通知_行ごとに1件():
    rows = [_check([], "on_track"), _check([], "on_track", hid="h2")]
    assert len(hypothesis_check_notifications(rows, {})) == 2
