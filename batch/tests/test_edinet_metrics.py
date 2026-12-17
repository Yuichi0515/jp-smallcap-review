"""フェーズ 2 の EDINET 指標のテスト。期待値は tests/expected/phase2_edinet_metrics.json（変更しない）。"""

import json
from pathlib import Path

import pytest

from jpsc.edinet_metrics import calc_edinet_metrics, kiyohara_level, owner_ratio, pick_balance

_CASES = json.loads(
    (Path(__file__).parent / "expected" / "phase2_edinet_metrics.json").read_text(encoding="utf-8")
)["cases"]
_TOL = 0.000001


@pytest.mark.parametrize("case", _CASES, ids=[c["name"][0] for c in _CASES])
def test_期待値の7項目と一致する(case):
    """例 A〜E のそれぞれで、7 項目が期待値と一致する。"""
    i = case["input"]
    actual = calc_edinet_metrics(i["close"], i["latest"], i["fy"], i["balance"], i["holders"])
    expected = case["expected"]
    assert set(actual) == set(expected)
    for key, exp in expected.items():
        if key == "edinet_flags":
            assert actual[key] == exp
        elif exp is None or isinstance(exp, str):
            assert actual[key] == exp, key
        else:
            assert actual[key] is not None, key
            assert abs(actual[key] - exp) <= _TOL, key


def test_清原流の判定は究極を優先する():
    assert kiyohara_level(1.0, 1.2) == "ultimate_1x"
    assert kiyohara_level(0.9, 0.5) == "realistic_0_5x"
    assert kiyohara_level(0.9, 0.499999) == "none"
    assert kiyohara_level(None, 0.6) == "realistic_0_5x"
    assert kiyohara_level(None, None) is None


def test_オーナー比率は大株主の行が無ければ計算しない():
    assert owner_ratio([]) is None
    assert owner_ratio(None) is None
    assert owner_ratio([{"ratio": 0.2, "is_officer": False}]) == 0.0


_BALANCES = [
    {"period_end": "2026-03-31", "submitted_at": "2026-06-25T09:00:00+09:00", "inventories": 1},
    {"period_end": "2026-09-30", "submitted_at": "2026-11-12T15:00:00+09:00", "inventories": 2},
    {"period_end": "2025-09-30", "submitted_at": None, "inventories": 3},
]


def test_提出日より前の日は前の期末の行を使う():
    """半期報告書の提出日の前日は、有報（3 月期末）の行を使う。"""
    assert pick_balance(_BALANCES, "2026-11-11")["inventories"] == 1


def test_提出日の当日から新しい期末の行を使う():
    assert pick_balance(_BALANCES, "2026-11-12")["inventories"] == 2


def test_対象日までに提出された行が無ければ_None():
    """提出日が無い行は使わない。"""
    assert pick_balance(_BALANCES, "2026-06-24") is None
    assert pick_balance([], "2026-11-12") is None
