"""スクリーニングの計算のテスト（期待値は tests/expected/m2_screening.json）。"""

import json
from pathlib import Path

import pytest

from jpsc.screening.rules import DEFAULT_PARAMS, merge_params, screen

_DATA = json.loads(
    (Path(__file__).parent / "expected" / "m2_screening.json").read_text(encoding="utf-8")
)
_CASES = {c["name"].split()[0]: c for c in _DATA["cases"]}
_S1_STOCKS = _CASES["S1"]["input"]["stocks"]
TOL = 0.000001


def _stocks(case):
    s = case["input"]["stocks"]
    return _S1_STOCKS if isinstance(s, str) else s


def _params(case):
    p = case["input"]["params"]
    return None if p == "default" else p


def _pairs(cands):
    return [(c.code, c.score) for c in cands]


def _assert_pairs(actual, expected):
    assert [a[0] for a in actual] == [e[0] for e in expected]
    for a, e in zip(actual, expected, strict=True):
        assert a[1] == pytest.approx(e[1], abs=TOL)


def test_初期値がJSONのdefault_paramsと同じ():
    """条件セットの初期値が expected の default_params と一致する。"""
    assert DEFAULT_PARAMS == _DATA["default_params"]


def test_一部だけの_paramsは区分ごとに初期値へ上書きされる():
    """params が一部だけのとき、区分ごとに初期値へ上書きしてから使う。"""
    p = merge_params({"kiyohara": {"top_n": 2}})
    assert p["kiyohara"]["top_n"] == 2
    assert p["kiyohara"]["min_net_cash_ratio"] == 0.5
    assert p["universe"] == DEFAULT_PARAMS["universe"]
    assert p["endo"] == DEFAULT_PARAMS["endo"]
    # 初期値そのものは書き換わらない
    assert DEFAULT_PARAMS["kiyohara"]["top_n"] == 10


@pytest.mark.parametrize("case", _DATA["cases"], ids=lambda c: c["name"].split()[0])
def test_例S1からS4でユニバースと候補が期待値と一致する(case):
    """例 S1〜S4 で universe、excluded、kiyohara、endo が期待値と一致する。"""
    r = screen(_stocks(case), _params(case))
    exp = case["expected"]
    if "universe" in exp:
        assert r.universe == exp["universe"]
    if "excluded" in exp:
        assert r.excluded == exp["excluded"]
    _assert_pairs(_pairs(r.kiyohara), exp["kiyohara"])
    _assert_pairs(_pairs(r.endo), exp["endo"])


@pytest.mark.parametrize("case", _DATA["cases"], ids=lambda c: c["name"].split()[0])
def test_選定理由のpoints合計がスコアと一致する(case):
    """各候補に指標ごとの理由を付け、points の合計がスコアと一致する。"""
    r = screen(_stocks(case), _params(case))
    for c in [*r.kiyohara, *r.endo]:
        assert c.reasons
        for reason in c.reasons:
            assert set(reason) == {"metric", "value", "points"}
        assert sum(x["points"] for x in c.reasons) == pytest.approx(c.score, abs=TOL)


def test_選定理由の指標と値と得点():
    """清原流 S1 の 1001 は、指標ごとの値と得点が理由に入る。"""
    r = screen(_S1_STOCKS)
    c = r.kiyohara[0]
    assert c.code == "1001"
    by = {x["metric"]: x for x in c.reasons}
    assert list(by) == ["net_cash_ratio", "pbr", "dividend_yield"]
    assert by["net_cash_ratio"]["value"] == 1.2
    assert by["net_cash_ratio"]["points"] == pytest.approx(50.0, abs=TOL)


def test_指標がnullでも例外にならず絞り込みでは除外されスコアでは0点():
    """null は絞り込みで条件を満たさない扱い、スコアでは 0 点。"""
    base = dict(_S1_STOCKS[0])
    null_keys = (
        "pbr",
        "per",
        "psr",
        "dividend_yield",
        "net_cash_ratio",
        "growth_rate",
        "op_growth",
        "temperature",
    )
    nulls = dict.fromkeys(null_keys)
    # 全指標 null（pbr も null なのでユニバースで除外）
    r = screen([{**base, **nulls, "code": "5001"}])
    assert r.excluded == {"5001": "pbr"}
    assert r.kiyohara == [] and r.endo == []
    # pbr だけある: 絞り込みの値が null なので候補に入らない
    r = screen([{**base, **nulls, "pbr": 1.0, "code": "5002"}])
    assert r.universe == ["5002"]
    assert r.kiyohara == [] and r.endo == []
    # 配当利回りが null: 候補には入り、その指標は 0 点
    r = screen([{**base, "code": "5003", "net_cash_ratio": 0.6, "dividend_yield": None}])
    by = {x["metric"]: x for x in r.kiyohara[0].reasons}
    assert by["dividend_yield"]["value"] is None
    assert by["dividend_yield"]["points"] == 0.0
