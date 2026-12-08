"""市場の体温と売買代金の計算のテスト（期待値は tests/expected の JSON）。"""

import json
from pathlib import Path

import pytest

from jpsc.metrics.temperature import avg_turnover_20d, calc_temperature

_DATA = json.loads(
    (Path(__file__).parent / "expected" / "m1_market_temperature.json").read_text(encoding="utf-8")
)
_CASES = {c["name"].split()[0]: c for c in _DATA["cases"]}
TOL = 0.000001


def _approx(actual, expected):
    if expected is None:
        assert actual is None
    else:
        assert actual == pytest.approx(expected, abs=TOL)


def _run(case, **kw):
    inp = case["input"]
    return calc_temperature(inp["closes"], inp["volumes"], **kw)


@pytest.mark.parametrize("case", _DATA["cases"], ids=lambda c: c["name"].split()[0])
def test_期待値の例ごとに4項目が一致する(case):
    r = _run(case)
    exp = case["expected"]
    _approx(r.ma_gap_25d, exp["ma_gap_25d"])
    _approx(r.volume_ratio, exp["volume_ratio"])
    _approx(r.position_52w, exp["position_52w"])
    assert r.temperature == exp["temperature"]


@pytest.mark.parametrize("case", _DATA["turnover_cases"], ids=lambda c: c["name"].split()[0])
def test_20日平均売買代金が期待値と一致する(case):
    _approx(
        avg_turnover_20d(case["input"]["turnovers"]),
        case["expected"]["avg_turnover_20d"],
    )


def test_T1は過熱():
    assert _run(_CASES["T1"]).temperature == "過熱"


def test_T3は放置():
    assert _run(_CASES["T3"]).temperature == "放置"


def test_T5は4項目すべてNone():
    r = _run(_CASES["T5"])
    assert (r.ma_gap_25d, r.volume_ratio, r.position_52w, r.temperature) == (
        None,
        None,
        None,
        None,
    )


def test_しきい値は引数で変えられ省略すると初期値():
    assert _run(_CASES["T1"]).temperature == "過熱"
    assert _run(_CASES["T1"], ma_gap_threshold=0.30).temperature == "平常"
    r = _run(
        _CASES["T3"],
        ma_gap_threshold=0.25,
        volume_surge_ratio=3.0,
        low_position=0.2,
        low_volume_ratio=0.7,
    )
    assert r.temperature == "放置"
    assert _run(_CASES["T3"], low_volume_ratio=0.5).temperature == "平常"
    assert _run(_CASES["T2"], volume_surge_ratio=4.0).temperature == "平常"


def test_高値と安値が同じで位置がNoneなら放置にはせず平常():
    closes = [1000] * 25
    volumes = [10000] * 15 + [1000] * 5
    r = calc_temperature(closes, volumes)
    assert r.position_52w is None
    assert r.volume_ratio is not None and r.volume_ratio <= 0.7
    assert r.temperature == "平常"


def test_取引の無い日を除いて計算し例外にならない():
    base = _CASES["T1"]["input"]
    closes = list(base["closes"])
    volumes = list(base["volumes"])
    closes.insert(5, None)
    volumes.insert(3, None)
    r = calc_temperature(closes, volumes)
    exp = _CASES["T1"]["expected"]
    _approx(r.ma_gap_25d, exp["ma_gap_25d"])
    assert r.temperature == "過熱"
    assert avg_turnover_20d([None] + [10.0] * 20) == 10.0
