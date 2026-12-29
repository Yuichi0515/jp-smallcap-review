"""最新の開示と現金の決算の選び方のテスト。期待値は tests/expected/m1_latest_disclosure.json（変更しない）。"""

import json
from pathlib import Path

import pytest

from jpsc.metrics.disclosure import resolve_latest
from jpsc.metrics.valuation import calc_valuation

_CASES = json.loads(
    (Path(__file__).parent / "expected" / "m1_latest_disclosure.json").read_text(encoding="utf-8")
)["cases"]


def _calc(case):
    inp = case["input"]
    latest, fy = resolve_latest(inp["disclosures"], inp["metric_date"])
    out = calc_valuation(inp["close"], latest, fy)
    out["net_cash_as_of"] = latest.get("net_cash_as_of") if latest else None
    return out


@pytest.mark.parametrize("case", _CASES, ids=[c["name"][:1] for c in _CASES])
def test_expected_cases(case):
    """期待値の 9 例がすべて一致する。"""
    actual = _calc(case)
    for key, exp in case["expected"].items():
        if exp is None or isinstance(exp, str):
            assert actual[key] == exp, key
        else:
            assert actual[key] == pytest.approx(exp, abs=1e-6), key


def _fs(disclosed, fye, **kw):
    base = {
        "disclosed_date": disclosed,
        "period_type": "2Q",
        "period_end": "2026-09-30",
        "fiscal_year_end": fye,
        "cash_eq": None,
        "total_assets": None,
        "equity": None,
        "shareholders_equity": None,
        "shares_outstanding": None,
        "forecast_sales": None,
        "forecast_net_profit": None,
        "forecast_dividend_annual": None,
    }
    return {**base, **kw}


def test_revision_for_previous_fiscal_year_is_not_used():
    """前の期の予想の修正（fiscal_year_end が決算より前）は、開示日が後でも使わない。"""
    fin = _fs(
        "2026-11-13",
        "2027-03-31",
        cash_eq=3,
        total_assets=5,
        equity=4,
        shares_outstanding=10,
        forecast_net_profit=250,
    )
    old_rev = _fs("2026-12-10", "2026-03-31", forecast_net_profit=999)
    latest, _ = resolve_latest([old_rev, fin], "2026-12-29")
    assert latest["forecast_net_profit"] == 250


def test_revision_is_judged_by_fiscal_year_end_not_period_end():
    """period_end が決算より前でも、fiscal_year_end が決算以降なら修正を使う。"""
    fin = _fs(
        "2026-11-13",
        "2027-03-31",
        period_end="2026-09-30",
        cash_eq=3,
        total_assets=5,
        equity=4,
        forecast_net_profit=250,
    )
    rev = _fs("2026-12-10", "2027-03-31", period_end="2026-06-30", forecast_net_profit=320)
    latest, _ = resolve_latest([fin, rev], "2026-12-29")
    assert latest["forecast_net_profit"] == 320


def test_no_cash_statement_gives_null_net_cash_as_of():
    """現金のそろった決算が無ければ、ネットキャッシュの 3 つと net_cash_as_of は null。"""
    fin = _fs("2026-11-13", "2027-03-31", total_assets=5, equity=4)
    latest, _ = resolve_latest([fin], "2026-12-29")
    assert latest["net_cash_as_of"] is None
    assert latest["cash_eq"] is None and latest["total_assets"] is None


def test_fy_ignores_forecast_revisions():
    """直近通期と前期は、総資産のある FY の決算だけから選ぶ。"""
    fy1 = _fs("2026-08-14", "2026-06-30", period_type="FY", total_assets=9, sales=5)
    fy0 = _fs("2025-08-14", "2025-06-30", period_type="FY", total_assets=8, sales=4)
    rev = _fs("2026-10-01", "2027-06-30", period_type="FY", forecast_sales=7)
    _, fy = resolve_latest([rev, fy0, fy1], "2026-12-29")
    assert [r["sales"] for r in fy] == [5, 4]


def test_no_statement_returns_none():
    """総資産のある決算が無ければ (None, [])。"""
    assert resolve_latest([_fs("2026-12-10", "2027-03-31", forecast_sales=1)], "2026-12-29") == (
        None,
        [],
    )
