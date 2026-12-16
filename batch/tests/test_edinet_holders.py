from jpsc.edinet_holders import (
    HOLDER_NAME,
    HOLDER_RATIO,
    HOLDER_SHARES,
    OFFICER_NAME,
    OFFICER_SHARES,
    OFFICER_TITLE,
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


def test_officer_without_shares_is_skipped():
    """役員の株式数が無い（空か 0）ときは行にしない"""
    rows = HOLDERS + officer(2, "佐藤 花子", "取締役", "") + officer(3, "鈴木 一郎", "監査役", "0")
    result = parse_holders(rows)
    assert [r.holder_name for r in result] == [
        "山田 太郎",
        "日本マスタートラスト信託銀行株式会社（信託口）",
    ]


def test_empty_rows():
    assert parse_holders([]) == []
