import pytest

from jpsc.edinet_balance import NO_BALANCE_SHEET, BalanceError, extract_balance


def row(element, value, year="当期末", scope="連結", context="CurrentYearInstant"):
    return {
        "element_id": f"jppfs_cor:{element}",
        "name": "",
        "context_id": context,
        "relative_year": year,
        "consolidated": scope,
        "period": "時点",
        "unit_id": "JPY",
        "unit": "円",
        "value": str(value),
    }


ASSETS = row("Assets", 1_000_000_000)


def test_debt_sums_listed_elements_and_excludes_lease():
    """連結の当期末の借入金を合計し、リース債務は含めず、debt_items に 2 要素だけ入る"""
    rows = [
        ASSETS,
        row("ShortTermLoansPayable", 100_000_000),
        row("LongTermLoansPayable", 250_000_000),
        row("LeaseObligationsNCL", 30_000_000),
    ]
    b = extract_balance(rows, "120")
    assert b.interest_bearing_debt == 350_000_000
    assert b.debt_items == {
        "ShortTermLoansPayable": 100_000_000,
        "LongTermLoansPayable": 250_000_000,
    }
    assert b.consolidated is True
    assert b.total_assets == 1_000_000_000


def test_prior_year_values_are_ignored():
    """前期末の値は使われない"""
    rows = [
        ASSETS,
        row("ShortTermLoansPayable", 100_000_000),
        row("ShortTermLoansPayable", 999_000_000, year="前期末", context="Prior1YearInstant"),
    ]
    assert extract_balance(rows, "120").interest_bearing_debt == 100_000_000


def test_individual_used_when_no_consolidated_rows():
    """連結の行が無いとき、個別の値を使い consolidated が false になる"""
    rows = [row("Assets", 5, scope="個別"), row("BondsPayable", 50_000_000, scope="個別")]
    b = extract_balance(rows, "120")
    assert b.interest_bearing_debt == 50_000_000
    assert b.consolidated is False


def test_debt_is_zero_when_no_debt_elements():
    """借入金と社債の要素が 1 つも無いとき、0 になる（null にしない）"""
    b = extract_balance([ASSETS], "120")
    assert b.interest_bearing_debt == 0
    assert b.debt_items == {}


def test_inventories_prefers_total_element():
    """Inventories と Merchandise の両方があるとき、Inventories の値になる"""
    rows = [ASSETS, row("Inventories", 80_000_000), row("Merchandise", 10_000_000)]
    assert extract_balance(rows, "120").inventories == 80_000_000


def test_inventories_sums_parts_when_no_total():
    """Inventories が無いとき、内訳の合計になる"""
    rows = [
        ASSETS,
        row("MerchandiseAndFinishedGoods", 40_000_000),
        row("RawMaterialsAndSupplies", 15_000_000),
    ]
    assert extract_balance(rows, "120").inventories == 55_000_000


def test_inventories_zero_when_none():
    assert extract_balance([ASSETS], "120").inventories == 0


def test_half_year_report_uses_interim_period_end():
    """半期報告書（160）では、当中間期末の行から値が取られる"""
    rows = [
        row("Assets", 7, year="当中間期末"),
        row("ShortTermLoansPayable", 11, year="当中間期末"),
        row("ShortTermLoansPayable", 999, year="当期末"),
    ]
    assert extract_balance(rows, "160").interest_bearing_debt == 11


def test_segment_rows_are_ignored():
    rows = [ASSETS, row("Inventories", 5, context="CurrentYearInstant_XSegmentMember")]
    assert extract_balance(rows, "120").inventories == 0


def test_missing_assets_raises():
    """jppfs_cor:Assets が無い書類は BalanceError"""
    with pytest.raises(BalanceError, match=NO_BALANCE_SHEET):
        extract_balance([row("ShortTermLoansPayable", 1)], "120")
