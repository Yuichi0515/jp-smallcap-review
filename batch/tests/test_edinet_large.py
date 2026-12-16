from jpsc.edinet_large import (
    PURPOSE,
    RATIO,
    RATIO_PREV,
    Activist,
    match_activist,
    parse_large_holding,
)

ACTIVISTS = [
    Activist(1, "ストラテジックキャピタル"),
    Activist(2, "オアシス・マネジメント", ("Oasis Management",)),
    Activist(
        3,
        "シティインデックスイレブンス",
        ("南青山不動産", "レノ", "エスグラントコーポレーション"),
    ),
]


def row(element_id, context_id, value):
    return {
        "element_id": element_id,
        "name": "",
        "context_id": context_id,
        "relative_year": "",
        "consolidated": "",
        "period": "",
        "unit_id": "",
        "unit": "",
        "value": value,
    }


def test_strategic_capital_is_activist():
    """提出者名が「株式会社ストラテジックキャピタル」のとき、is_activist が true で id が当たる"""
    m = match_activist("株式会社ストラテジックキャピタル", ACTIVISTS)
    assert m.is_activist is True
    assert m.activist_id == 1


def test_alias_minami_aoyama():
    """提出者名が「株式会社南青山不動産」のとき、シティインデックスイレブンスの別名として当たる"""
    m = match_activist("株式会社南青山不動産", ACTIVISTS)
    assert (m.is_activist, m.activist_id) == (True, 3)


def test_oasis_ignores_case_and_ltd():
    """「Oasis Management Company Ltd.」のとき、オアシス・マネジメントに当たる"""
    m = match_activist("Oasis Management Company Ltd.", ACTIVISTS)
    assert (m.is_activist, m.activist_id) == (True, 2)
    m = match_activist("ＯＡＳＩＳ　MANAGEMENT co., ltd.", ACTIVISTS)
    assert m.activist_id == 2


def test_nomura_is_not_activist():
    """「野村アセットマネジメント株式会社」のとき、is_activist が false、activist_id が null"""
    m = match_activist("野村アセットマネジメント株式会社", ACTIVISTS)
    assert (m.is_activist, m.activist_id) == (False, None)


def test_empty_filer_does_not_match():
    assert match_activist("株式会社", ACTIVISTS).is_activist is False


def test_ratio_and_prev():
    """保有割合 0.0712、前回 0.0560 の変更報告書のとき、ratio と ratio_prev が取れる"""
    rows = [
        row(RATIO, "FilingDateInstant", "0.0712"),
        row(RATIO_PREV, "FilingDateInstant", "0.0560"),
        row(PURPOSE, "FilingDateInstant", "純投資"),
    ]
    v = parse_large_holding(rows)
    assert v.ratio == 0.0712
    assert v.ratio_prev == 0.0560
    assert v.purpose == "純投資"


def test_total_row_preferred_over_joint_holder():
    rows = [
        row(RATIO, "FilingDateInstant_Holder1Member", "0.03"),
        row(RATIO, "FilingDateInstant", "0.0712"),
    ]
    assert parse_large_holding(rows).ratio == 0.0712


def test_percent_notation_and_missing():
    v = parse_large_holding([row(RATIO, "FilingDateInstant", "7.12%")])
    assert v.ratio == 0.0712
    assert v.ratio_prev is None
    assert v.purpose is None
