from datetime import date

from jpsc.edinet_holders import OFFICER_NAME, OFFICER_TITLE
from jpsc.edinet_profile import (
    AVERAGE_AGE,
    COMPANY_HISTORY,
    OFFICER_CAREER,
    parse_profile,
)


def row(element_id, value, context_id="c"):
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


def listed(text):
    return parse_profile([row(COMPANY_HISTORY, text)]).listed_on


def officer(n, name, title):
    ctx = f"Row{n}Member"
    return [row(OFFICER_NAME, name, ctx), row(OFFICER_TITLE, title, ctx)]


def test_上場の月から_listed_on_を作る_日が無ければ1日():
    assert listed("2023年6月 東京証券取引所グロース市場に株式を上場") == date(2023, 6, 1)


def test_上場が複数なら一番古い_移行や子会社は数えない():
    text = (
        "2018年3月 東京証券取引所マザーズに上場\n"
        "2022年4月 東京証券取引所グロース市場へ移行\n"
        "2015年1月 子会社が東京証券取引所に上場\n"
        "2016年2月 市場変更により上場市場を変更"
    )
    assert listed(text) == date(2018, 3, 1)
    assert listed("2022年4月 グロース市場へ移行\n2015年1月 子会社が上場") is None


def test_和暦と全角数字を読める():
    assert listed("令和５年６月 グロース市場に上場") == date(2023, 6, 1)
    assert listed("<p>平成30年3月</p><p>マザーズに上場</p>") == date(2018, 3, 1)
    assert listed("令和元年10月 東証に上場") == date(2019, 10, 1)


def test_上場の記載が無ければ_None():
    assert listed("2000年1月 会社を設立") is None
    assert parse_profile([]).listed_on is None


def test_社長を判定する_会長だけは社長としない():
    rows = (
        officer(1, "山田 太郎", "代表取締役会長")
        + officer(2, "鈴木 一郎", "代表取締役副社長")
        + officer(3, "佐藤 次郎", "代表取締役CEO")
    )
    assert parse_profile(rows).president_name == "佐藤 次郎"
    assert parse_profile(officer(1, "田中 花子", "代表執行役社長")).president_name == "田中 花子"
    assert parse_profile(officer(1, "山田 太郎", "代表取締役会長")).president_name is None


def test_社長の肩書きが誰にも無いときだけ_代表取締役が1人ならその人を社長とする():
    one = officer(1, "山田 太郎", "代表取締役") + officer(2, "鈴木 一郎", "取締役")
    assert parse_profile(one).president_name == "山田 太郎"
    mixed = officer(1, "山田 太郎", "代表取締役会長") + officer(2, "鈴木 一郎", "代表取締役")
    assert parse_profile(mixed).president_name == "鈴木 一郎"
    assert parse_profile(officer(1, "田中 花子", "代表執行役")).president_name == "田中 花子"


def test_代表取締役が2人以上や除外役職だけなら_None():
    two = officer(1, "山田 太郎", "代表取締役") + officer(2, "鈴木 一郎", "代表取締役")
    assert parse_profile(two).president_name is None
    excluded = (
        officer(1, "A", "代表取締役副社長")
        + officer(2, "B", "代表取締役専務")
        + officer(3, "C", "代表取締役常務")
    )
    assert parse_profile(excluded).president_name is None


def test_社長の肩書きがあれば_代表取締役だけの人は社長にしない():
    rows = officer(1, "山田 太郎", "代表取締役") + officer(2, "鈴木 一郎", "取締役社長")
    assert parse_profile(rows).president_name == "鈴木 一郎"
    rows = officer(1, "山田 太郎", "代表取締役副社長") + officer(2, "鈴木 一郎", "代表取締役")
    assert parse_profile(rows).president_name == "鈴木 一郎"


def career_block(*pairs):
    return row(OFFICER_CAREER, "".join(f"<tr><td>{n}</td><td>{c}</td></tr>" for n, c in pairs))


def test_当社設立の社長は創業社長():
    rows = officer(1, "山田太郎", "代表取締役社長") + officer(2, "鈴木一郎", "取締役")
    rows.append(
        career_block(
            (
                "山田太郎",
                "1990年 東京大学卒業。2005年 当社を設立し代表取締役社長に就任。現在に至る",
            ),
            ("鈴木一郎", "2010年 当社設立に参画"),
        )
    )
    p = parse_profile(rows)
    assert p.founder_active is True
    assert p.founder_evidence == "2005年 当社を設立し代表取締役社長に就任"


def test_設立の記載が無い社長や子会社設立だけは_false():
    rows = officer(1, "山田太郎", "代表取締役社長") + officer(2, "鈴木一郎", "取締役")
    rows.append(
        career_block(
            ("山田太郎", "1990年 A社入社。2010年 子会社設立。2015年 当社入社"),
            ("鈴木一郎", "2000年 当社設立"),
        )
    )
    p = parse_profile(rows)
    assert p.founder_active is False
    assert p.founder_evidence is None


def test_社長か略歴が無ければ_None():
    assert parse_profile([]).founder_active is None
    only_career = [career_block(("山田太郎", "当社設立"))]
    assert parse_profile(only_career).founder_active is None
    p = parse_profile(officer(1, "山田太郎", "代表取締役社長"))
    assert p.president_name == "山田太郎"
    assert p.founder_active is None


def _founder_of(career):
    rows = officer(1, "山田太郎", "代表取締役社長") + [row(OFFICER_CAREER, career, "Row1Member")]
    return parse_profile(rows)


def test_改行の無い略歴から創業の経歴だけを根拠にする():
    p = _founder_of(
        "2001年10月株式会社サイバーエージェント入社2004年３月同社マネージャー就任"
        "2010年4月当社設立2015年6月当社取締役就任"
    )
    assert p.founder_active is True
    assert p.founder_evidence == "2010年4月当社設立"


def test_創業と判定する書き方():
    for text in (
        "2005年4月当社設立",
        "2005年4月当社 設立",
        "2005年4月当社を設立",
        "2005年4月当社を創業",
        "2005年4月当社創業",
        "2005年4月当社（現 ○○）設立",
        "2005年4月当社設立 代表取締役社長就任（現任）",
        "2005年4月株式会社○○（現当社）設立",
        "2005年4月株式会社○○（現 当社）を設立",
        "2005年4月○○（現・当社）創業",
        "2005年4月有限会社○○（現：当社）設立",
    ):
        assert _founder_of(text).founder_active is True, text


def test_創業と判定しない書き方():
    for text in (
        "2005年4月当社入社",
        "2005年4月当社子会社の株式会社○○設立",
        "2005年4月株式会社○○設立",
        "2005年4月当社の関連会社○○を設立",
        "2005年4月当社代表取締役社長就任",
        "2005年4月株式会社○○（現当社）入社",
    ):
        p = _founder_of(text)
        assert p.founder_active is False, text
        assert p.founder_evidence is None


def age(value):
    return parse_profile([row(AVERAGE_AGE, value)]).average_age


def test_平均年齢():
    assert age("34.5") == 34.5
    assert age("34.5歳") == 34.5
    assert age("３４．５") == 34.5
    assert age("17.9") is None
    assert age("80.1") is None
    assert age("") is None
    assert age("-") is None
