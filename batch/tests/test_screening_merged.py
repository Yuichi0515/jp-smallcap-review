"""合流戦略の選定のテスト（期待値は tests/expected/m7_merged.json）。"""

import json
from pathlib import Path

import pytest

from jpsc.screening.merged import (
    DEFAULT_MERGED_PARAMS,
    merge_merged_params,
    screen_merged,
)

_DATA = json.loads(
    (Path(__file__).parent / "expected" / "m7_merged.json").read_text(encoding="utf-8")
)
TOL = 0.000001


def test_初期値がJSONのdefault_paramsと同じ():
    """DEFAULT_MERGED_PARAMS が m7_merged.json の default_params と一致する。"""
    assert DEFAULT_MERGED_PARAMS == _DATA["default_params"]


def _approx_map(actual, expected):
    assert list(actual) == list(expected)
    for k, e in expected.items():
        if e is None:
            assert actual[k] is None
        else:
            assert actual[k] == pytest.approx(e, abs=TOL)


@pytest.mark.parametrize("case", _DATA["cases"], ids=lambda c: c["name"].split()[0])
def test_例G1からG4で期待値と一致する(case):
    """G1〜G4 で universe、cash_adjusted_per、future_score、unmet、merged が一致する。"""
    r = screen_merged(_DATA["stocks"], case["params"])
    exp = case["expected"]
    assert r.universe == exp["universe"]
    _approx_map(r.cash_adjusted_per, exp["cash_adjusted_per"])
    _approx_map(r.future_score, exp["future_score"])
    assert r.unmet == exp["unmet"]
    assert [c.code for c in r.merged] == [e[0] for e in exp["merged"]]
    for c, e in zip(r.merged, exp["merged"], strict=True):
        assert c.score == pytest.approx(e[1], abs=TOL)


def test_paramsは項目ごとに深く上書きされる():
    """conditions.growth_rate.min だけ渡しても、penalty と mode は初期値のまま。"""
    p = merge_merged_params({"merged": {"conditions": {"growth_rate": {"min": 0.3}}}})
    g = p["merged"]["conditions"]["growth_rate"]
    assert g == {"mode": "penalty", "min": 0.3, "penalty": 10}
    assert p["merged"]["conditions"]["per"] == {"mode": "penalty", "penalty": 10}
    assert DEFAULT_MERGED_PARAMS["merged"]["conditions"]["growth_rate"]["min"] == 0.1


@pytest.mark.parametrize("mode", ["", "must", None, "PENALTY"])
def test_modeが不正ならValueError(mode):
    """mode が required、penalty、off のどれでもないとき ValueError になる。"""
    params = {"merged": {"conditions": {"per": {"mode": mode}}}}
    with pytest.raises(ValueError):
        merge_merged_params(params)
    with pytest.raises(ValueError):
        screen_merged(_DATA["stocks"], params)


def test_reasonsに指標と減点と将来性が入る():
    """reasons に指標ごとの値と得点、減点（マイナス）、将来性 5 項目の当てはまりが入る。"""
    r = screen_merged(_DATA["stocks"], {})
    by_code = {c.code: c for c in r.merged}

    c = by_code["3004"]
    metrics = [x for x in c.reasons if x["kind"] == "metric"]
    assert [x["metric"] for x in metrics] == list(DEFAULT_MERGED_PARAMS["merged"]["weights"])
    assert sum(x["points"] for x in c.reasons if x["kind"] != "future") == pytest.approx(c.score)
    penalties = {x["metric"]: x["points"] for x in c.reasons if x["kind"] == "penalty"}
    assert penalties == {"burning_cash": -20, "op_growth": -10, "op_loss_streak": -20, "per": -10}

    future = {x["metric"]: x["result"] for x in by_code["3005"].reasons if x["kind"] == "future"}
    assert future == {
        "listed_years": "当てはまる",
        "founder_active": "不明",
        "owner_ratio": "当てはまる",
        "uptrend": "当てはまる",
        "average_age": "当てはまる",
    }
    future = {x["metric"]: x["result"] for x in by_code["3002"].reasons if x["kind"] == "future"}
    assert set(future.values()) == {"当てはまらない"}
