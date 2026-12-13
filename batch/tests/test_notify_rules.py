"""通知の判定のテスト（期待値は tests/expected/m4_notifications.json）。"""

import json
from pathlib import Path

import pytest

from jpsc.notify.rules import DEFAULT_RULES, judge, merge_rules

_DATA = json.loads(
    (Path(__file__).parent / "expected" / "m4_notifications.json").read_text(encoding="utf-8")
)
_CASES = _DATA["judge_cases"]
TOL = 0.000001


def _close(actual, expected, path=""):
    if isinstance(expected, dict):
        assert isinstance(actual, dict), path
        assert set(actual) == set(expected), path
        for k, v in expected.items():
            _close(actual[k], v, f"{path}.{k}")
    elif isinstance(expected, list):
        assert isinstance(actual, list) and len(actual) == len(expected), path
        for i, (a, e) in enumerate(zip(actual, expected, strict=True)):
            _close(a, e, f"{path}[{i}]")
    elif isinstance(expected, float) and not isinstance(expected, bool):
        assert actual == pytest.approx(expected, abs=TOL), path
    else:
        assert actual == expected, path


def test_判定の例は全12例ある():
    assert len(_CASES) == 12


@pytest.mark.parametrize("case", _CASES, ids=[c["name"].split()[0] for c in _CASES])
def test_judge_cases(case):
    """judge_cases の各例で、出力が expected と一致する（dedupe_key 順で比べる）。"""
    i = case["input"]
    out = judge(
        i["date"],
        i["rules"],
        i["plans"],
        i["volumes"],
        i["kiyohara_levels"],
        i["candidates"],
    )
    _close(
        sorted(out, key=lambda n: n["dedupe_key"]),
        sorted(case["expected"], key=lambda n: n["dedupe_key"]),
    )


def test_default_rules_は期待値の初期設定と同じ():
    assert merge_rules("default") == _DATA["default_rules"]
    assert DEFAULT_RULES == _DATA["default_rules"]


def test_merge_rules_は種類ごとに上書きし_元を変えない():
    merged = merge_rules({"target": {"priority": "mid"}})
    assert merged["target"] == {"enabled": True, "priority": "mid"}
    assert merged["stop_loss"] == _DATA["default_rules"]["stop_loss"]
    assert DEFAULT_RULES["target"]["priority"] == "high"


def _plan(code, name, status, close):
    return {
        "code": code,
        "name": name,
        "status": status,
        "entry_price": 1000,
        "stop_loss_pct": 20,
        "target_price": None,
        "close": close,
    }


def test_取得価格1000円_損切り20_終値820円なら_損切りの通知が1件でタイトルが決まる():
    out = judge("2026-12-10", "default", [_plan("1001", "テストA", "holding", 820)], {}, {}, None)
    assert [n["type"] for n in out] == ["stop_loss"]
    assert out[0]["title"] == "テストA（1001）損切りまで 2.4%"


def test_planned_の計画は終値が損切りラインを下回っても_損切りの通知を作らない():
    out = judge("2026-12-10", "default", [_plan("1005", "テストE", "planned", 790)], {}, {}, None)
    assert out == []
