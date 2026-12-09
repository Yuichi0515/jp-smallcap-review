"""短期見通しの計算のテスト（期待値は tests/expected/m2_forecast.json）。"""

import json
from datetime import date
from pathlib import Path

import pytest

from jpsc.screening.forecast import DEFAULT_K, add_business_days, answer, forecast

_DATA = json.loads(
    (Path(__file__).parent / "expected" / "m2_forecast.json").read_text(encoding="utf-8")
)
_FORECASTS = {c["name"].split()[0]: c for c in _DATA["forecast_cases"]}
_ANSWERS = {c["name"].split()[0]: c for c in _DATA["answer_cases"]}
TOL = 0.000001


def _run(case):
    i = case["input"]
    return forecast(date.fromisoformat(i["base_date"]), i["closes"])


@pytest.mark.parametrize("key", ["F1", "F2", "F3"])
def test_forecast_matches_expected(key):
    """σ、1d・5d・20d の下限・上限・期日の目安が期待値と一致する。"""
    case = _FORECASTS[key]
    result = _run(case)
    exp = case["expected"]
    assert result is not None
    assert result.sigma == pytest.approx(exp["sigma"], abs=TOL)
    assert set(result.ranges) == set(exp["ranges"])
    for label, e in exp["ranges"].items():
        r = result.ranges[label]
        assert r.low == pytest.approx(e["low"], abs=TOL)
        assert r.high == pytest.approx(e["high"], abs=TOL)
        assert r.due_date.isoformat() == e["due_date"]


def test_forecast_none_when_fewer_than_61_closes():
    """F4: 終値が 61 日分に満たないときは None を返す。"""
    case = _FORECASTS["F4"]
    assert case["expected"] is None
    assert _run(case) is None


def test_forecast_uses_only_latest_61_closes():
    """終値が 61 日分より多いときは直近 61 日分だけを使う（F3、先頭に外れ値を足しても同じ）。"""
    assert len(_FORECASTS["F3"]["input"]["closes"]) > 61
    i = _FORECASTS["F1"]["input"]
    base = date.fromisoformat(i["base_date"])
    padded = [5000.0, 1.0, *i["closes"]]
    assert forecast(base, padded) == forecast(base, i["closes"])


def test_default_k_matches_json():
    """幅の係数 k の初期値は JSON の k（1.0）と同じ。"""
    assert DEFAULT_K == _DATA["k"] == 1.0


@pytest.mark.parametrize("key", ["A1", "A2", "A3"])
def test_answer_matches_expected(key):
    """判定（hit / miss）とリターンが期待値と一致する。上限・下限ちょうどは hit。"""
    i = _ANSWERS[key]["input"]
    e = _ANSWERS[key]["expected"]
    verdict, ret = answer(i["base_close"], i["low"], i["high"], i["actual_close"])
    assert verdict == e["verdict"]
    assert ret == pytest.approx(e["return"], abs=TOL)


def test_answer_lower_bound_is_hit():
    """下限ちょうども hit。"""
    assert answer(1000, 950, 1050, 950)[0] == "hit"


def test_due_date_skips_weekends_only():
    """期日の目安は土日を除いて数え、祝日は考えない（F1 の 20 営業日は 2027-01-01）。"""
    assert add_business_days(date(2026, 12, 4), 20) == date(2027, 1, 1)
    assert add_business_days(date(2026, 12, 4), 1) == date(2026, 12, 7)
