"""M1 の指標計算のテスト。期待値は tests/expected/m1_valuation.json（変更しない）。"""

import json
from pathlib import Path

import pytest

from jpsc.metrics.valuation import calc_valuation

_CASES = json.loads(
    (Path(__file__).parent / "expected" / "m1_valuation.json").read_text(encoding="utf-8")
)["cases"]
_BY_PREFIX = {c["name"][0]: c for c in _CASES}
_TOL = 0.000001


def _run(case):
    i = case["input"]
    return calc_valuation(i["close"], i["latest"], i["fy"])


@pytest.mark.parametrize("case", _CASES, ids=[c["name"][0] for c in _CASES])
def test_期待値の12項目と一致する(case):
    """例 A〜D のそれぞれで、12 項目が期待値と一致する。"""
    actual = _run(case)
    expected = case["expected"]
    assert set(actual) == set(expected)
    for key, exp in expected.items():
        if key == "trap_flags":
            assert set(actual[key]) == set(exp)
            assert len(actual[key]) == len(set(actual[key]))
        elif exp is None or isinstance(exp, str):
            assert actual[key] == exp, key
        else:
            assert actual[key] is not None, key
            assert abs(actual[key] - exp) <= _TOL, key


def test_自己株ありの時価総額は自己株式を含めて50億円():
    """例 A（自己株あり）のとき、時価総額は自己株式を含む期末発行済株式数 × 終値で 50 億円になる。"""
    assert _run(_BY_PREFIX["A"])["market_cap"] == 5_000_000_000


def test_会社予想なしはPERとPSRが実績で代用される():
    """例 B（会社予想なし）のとき、PER と PSR は直近通期の実績で代用され、40.0 と 2.5 になる。"""
    r = _run(_BY_PREFIX["B"])
    assert r["per"] == pytest.approx(40.0)
    assert r["psr"] == pytest.approx(2.5)


def test_予想純利益がマイナスならPERと配当性向はNoneで警告3つ():
    """例 C（予想純利益がマイナス）のとき、PER と配当性向は None、警告フラグは 3 つ。"""
    r = _run(_BY_PREFIX["C"])
    assert r["per"] is None
    assert r["payout_ratio"] is None
    assert set(r["trap_flags"]) == {"burning_cash", "no_return", "op_loss_streak"}


def test_前期の営業利益がマイナスなら営業利益成長率はNone():
    """例 D（前期の営業利益がマイナス）のとき、営業利益成長率は None になる。"""
    assert _run(_BY_PREFIX["D"])["op_growth"] is None


@pytest.mark.parametrize("missing", ["shares", "close"])
def test_株数か終値が無ければ時価総額を使う指標はNone(missing):
    """期末発行済株式数か終値が無いとき、時価総額とそれを使う指標はすべて None になり、例外にならない。"""
    i = _BY_PREFIX["A"]["input"]
    latest = dict(i["latest"])
    close = i["close"]
    if missing == "shares":
        latest["shares_outstanding"] = None
    else:
        close = None
    r = calc_valuation(close, latest, i["fy"])
    for key in ("market_cap", "per", "pbr", "psr", "nc_ratio_ultimate", "kiyohara_level"):
        assert r[key] is None, key
    if missing == "shares":
        assert r["payout_ratio"] is None
    else:
        assert r["dividend_yield"] is None


def test_通期が1つだけなら成長率と2期分の警告は判定しない():
    """直近通期の開示が 1 つだけのとき、成長率と burning_cash、op_loss_streak は判定せず、例外にならない。"""
    i = _BY_PREFIX["C"]["input"]
    r = calc_valuation(i["close"], i["latest"], i["fy"][:1])
    assert r["sales_growth"] is None
    assert r["op_growth"] is None
    assert "burning_cash" not in r["trap_flags"]
    assert "op_loss_streak" not in r["trap_flags"]
    assert calc_valuation(i["close"], i["latest"], [])["sales_growth"] is None
