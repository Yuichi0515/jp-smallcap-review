from jpsc.edinet_holders import (
    HOLDER_NAME,
    HOLDER_RATIO,
    HOLDER_SHARES,
    OFFICER_NAME,
    OFFICER_NAME_PROPOSAL,
    OFFICER_SHARES,
    OFFICER_SHARES_PROPOSAL,
    OFFICER_TITLE,
    OFFICER_TITLE_PROPOSAL,
    parse_holders,
)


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


def holder(n, name, shares, ratio):
    ctx = f"FilingDateInstant_No{n}MajorShareholdersMember"
    return [
        row(HOLDER_NAME, ctx, name),
        row(HOLDER_SHARES, ctx, shares),
        row(HOLDER_RATIO, ctx, ratio),
    ]


def officer(n, name, title, shares):
    ctx = f"FilingDateInstant_Row{n}Member"
    return [
        row(OFFICER_NAME, ctx, name),
        row(OFFICER_TITLE, ctx, title),
        row(OFFICER_SHARES, ctx, shares),
    ]


HOLDERS = holder(1, "山田 太郎", "3000000", "0.253") + holder(
    2, "日本マスタートラスト信託銀行株式会社（信託口）", "1,000,000", "0.084"
)


def test_holders_rank_and_ratio():
    """大株主 1 位と 2 位の行が返り、1 位の ratio が 0.253 になる"""
    result = parse_holders(HOLDERS)
    assert [r.rank for r in result] == [1, 2]
    assert result[0].holder_name == "山田 太郎"
    assert result[0].shares == 3_000_000
    assert result[0].ratio == 0.253
    assert result[1].shares == 1_000_000
    assert result[1].is_officer is False


def test_percent_text_is_converted():
    """「25.3%」のような表記も 0.253 になる"""
    result = parse_holders(holder(1, "山田 太郎", "3000000", "25.3%"))
    assert result[0].ratio == 0.253


def test_officer_matches_ignoring_spaces():
    """全角と半角の空白の違いを無視して役員と一致し、is_officer と役職名が入る"""
    rows = HOLDERS + officer(1, "山田　太郎", "代表取締役社長", "3000000")
    result = parse_holders(rows)
    assert len(result) == 2
    assert result[0].is_officer is True
    assert result[0].officer_title == "代表取締役社長"
    assert result[1].is_officer is False


def test_officer_not_in_holders():
    """大株主にいない役員は rank なし・ratio なしの行になる"""
    rows = HOLDERS + officer(2, "佐藤 花子", "取締役", "50,000")
    result = parse_holders(rows)
    last = result[-1]
    assert last.rank is None
    assert last.is_officer is True
    assert last.holder_name == "佐藤 花子"
    assert last.shares == 50_000
    assert last.ratio is None
    assert last.officer_title == "取締役"


def test_officer_row_with_ordinary_shares_element():
    """役員「山田太郎」の持株数が 120000 のとき、is_officer が true で shares と役職が返る"""
    result = parse_holders(officer(1, "山田太郎", "代表取締役社長", "120000"))
    assert len(result) == 1
    assert result[0].is_officer is True
    assert result[0].shares == 120_000
    assert result[0].officer_title == "代表取締役社長"


def test_officer_also_top_holder_is_one_row():
    """役員が大株主 1 位にもいる（空白の違いだけ）とき、行は 1 件で rank 1・is_officer true"""
    rows = holder(1, "山田 太郎", "3000000", "0.253") + officer(1, "山田太郎", "取締役", "3000000")
    result = parse_holders(rows)
    assert len(result) == 1
    assert result[0].rank == 1
    assert result[0].is_officer is True


def proposal_officer(n, name, title, shares):
    ctx = f"FilingDateInstant_ProposalRow{n}Member"
    return [
        row(OFFICER_NAME_PROPOSAL, ctx, name),
        row(OFFICER_TITLE_PROPOSAL, ctx, title),
        row(OFFICER_SHARES_PROPOSAL, ctx, shares),
    ]


def test_officer_only_in_proposal_elements():
    """役員が Proposal の要素にだけ載っていても、役員の行が返る"""
    result = parse_holders(proposal_officer(1, "佐藤 花子", "取締役", "50,000"))
    assert len(result) == 1
    assert result[0].is_officer is True
    assert result[0].shares == 50_000
    assert result[0].officer_title == "取締役"


def test_officer_in_both_is_one_row():
    """同じ役員が通常と Proposal の両方にあるとき、役員の行は 1 件"""
    rows = officer(1, "佐藤 花子", "取締役", "50000") + proposal_officer(
        1, "佐藤　花子", "取締役", "50000"
    )
    result = parse_holders(rows)
    assert len(result) == 1
    assert result[0].shares == 50_000


def test_officer_without_shares_element_has_null_shares():
    """持株数の要素が無い役員は、shares が null の行になる（例外にならない）"""
    rows = [
        row(OFFICER_NAME, "FilingDateInstant_Row1Member", "佐藤 花子"),
        row(OFFICER_TITLE, "FilingDateInstant_Row1Member", "取締役"),
    ]
    result = parse_holders(rows)
    assert len(result) == 1
    assert result[0].shares is None
    assert result[0].is_officer is True


def test_empty_rows():
    assert parse_holders([]) == []
