"""disclosure（決算数値の更新・アクティビスト以外の大量保有報告の通知）のテスト。Supabase は偽のクライアント。"""

from test_catalyst import DATE, FakeSupabase, holding, make_db

from jpsc import catalyst
from jpsc.disclosure import earnings_update_notifications, large_holding_notifications

PLANS = [{"code": "13010", "name": "テスト"}]
TDNET = "https://www.release.tdnet.info/inbs/I_main_00.html"


def fs(disclosed_date, code="13010", **kw):
    row = {
        "code": code,
        "disclosed_date": disclosed_date,
        "doc_type": "3QFinancialStatements_Consolidated_JP",
        "sales": 1_234_000_000,
        "op_income": 123_000_000,
        "forecast_op_income": 200_000_000,
    }
    return {**row, **kw}


def db_with(fin=None, large=None):
    return FakeSupabase({"financial_statements": fin or [], "large_holdings": large or []})


def test_決算数値の更新で中優先度の通知が1件作られ_タイトルは億円表記():
    """受け入れ条件: 開示日が期間内の行で disclosure_earnings / mid、タイトル・本文・detail。"""
    db = db_with(fin=[fs("2026-12-08")])
    out = earnings_update_notifications(db, PLANS, DATE)
    assert len(out) == 1
    n = out[0]
    assert (n["type"], n["priority"], n["code"]) == ("disclosure_earnings", "mid", "13010")
    assert n["title"] == "テスト: 決算の数値が出ました（売上 12.3 億円、営業利益 1.2 億円）"
    assert n["body"] == f"本文は TDnet で確認してください: {TDNET}"
    assert n["dedupe_key"] == "disclosure_earnings:13010:2026-12-08"
    assert n["detail"] == {
        "disclosed_date": "2026-12-08",
        "doc_type": "3QFinancialStatements_Consolidated_JP",
        "sales": 1_234_000_000,
        "op_income": 123_000_000,
        "forecast_op_income": 200_000_000,
    }


def test_値がnullなら不明と表示する():
    """受け入れ条件: 値が null なら「不明」。"""
    db = db_with(fin=[fs("2026-12-08", sales=None, op_income=None)])
    (n,) = earnings_update_notifications(db, PLANS, DATE)
    assert n["title"] == "テスト: 決算の数値が出ました（売上 不明 億円、営業利益 不明 億円）"


def test_決算は4日前から対象日までが対象で_5日前は対象外():
    """受け入れ条件: 対象日の 4 日前から対象日まで。"""
    db = db_with(fin=[fs("2026-12-06"), fs("2026-12-05", code="13010"), fs("2026-12-11")])
    out = earnings_update_notifications(db, PLANS, DATE)
    assert [n["detail"]["disclosed_date"] for n in out] == ["2026-12-06"]


def test_同じ開示日に複数行あるときは先の1行だけ使う():
    """受け入れ条件: 同じ開示日に複数行あるときは先に並んだ 1 行。"""
    db = db_with(fin=[fs("2026-12-08", sales=5e8), fs("2026-12-08", sales=9e8)])
    out = earnings_update_notifications(db, PLANS, DATE)
    assert len(out) == 1
    assert out[0]["detail"]["sales"] == 5e8


def test_保有監視でない銘柄の決算は通知されない():
    """受け入れ条件: plans の銘柄だけが対象。"""
    db = db_with(fin=[fs("2026-12-08", code="99990")])
    assert earnings_update_notifications(db, PLANS, DATE) == []
    assert earnings_update_notifications(db, [], DATE) == []


def test_大量保有報告_アクティビスト以外で中優先度の通知が作られる():
    """受け入れ条件: is_activist が false の行で disclosure_large_holding / mid。"""
    row = holding("2026-12-08T10:00:00+09:00", is_activist=False)
    row["filer_name"] = "〇〇投資"
    db = db_with(large=[row])
    (n,) = large_holding_notifications(db, PLANS, DATE)
    assert (n["type"], n["priority"], n["code"]) == ("disclosure_large_holding", "mid", "13010")
    assert n["title"] == "テスト: 大量保有報告（〇〇投資 7.12%、前回 5%）"
    assert n["dedupe_key"] == "disclosure_large_holding:S100A"
    assert n["detail"] == {
        "doc_id": "S100A",
        "filer_name": "〇〇投資",
        "ratio": 0.0712,
        "ratio_prev": 0.05,
        "purpose": "純投資及び状況に応じて経営陣への助言",
    }


def test_大量保有報告_前回がnullなら前回を出さず_割合がnullなら割合不明():
    """受け入れ条件: ratio_prev が null なら「（〇〇投資 7.12%）」、ratio が null なら「割合不明」。"""
    a = holding("2026-12-08T10:00:00+09:00", is_activist=False, doc_id="A")
    a.update(filer_name="〇〇投資", ratio_prev=None)
    b = holding("2026-12-08T11:00:00+09:00", is_activist=False, doc_id="B")
    b.update(filer_name="〇〇投資", ratio=None, ratio_prev=None)
    out = large_holding_notifications(db_with(large=[a, b]), PLANS, DATE)
    assert out[0]["title"] == "テスト: 大量保有報告（〇〇投資 7.12%）"
    assert out[1]["title"] == "テスト: 大量保有報告（〇〇投資 割合不明）"


def test_アクティビストの報告ではdisclosure_large_holdingを作らない():
    """受け入れ条件: is_activist が true の行は catalyst_activist と二重にしない。"""
    db = db_with(large=[holding("2026-12-08T10:00:00+09:00", is_activist=True)])
    assert large_holding_notifications(db, PLANS, DATE) == []


def test_大量保有報告は4日前_日本時間_から対象日までが対象():
    """受け入れ条件: 期間の決め方は activist_notifications と同じ。"""
    rows = [
        holding("2026-12-05T23:59:00+09:00", is_activist=False, doc_id="OLD"),
        holding("2026-12-06T00:00:00+09:00", is_activist=False, doc_id="EDGE"),
        holding("2026-12-10T23:59:00+09:00", is_activist=False, doc_id="LAST"),
        holding("2026-12-11T00:00:00+09:00", is_activist=False, doc_id="NEXT"),
    ]
    out = large_holding_notifications(db_with(large=rows), PLANS, DATE)
    assert [n["detail"]["doc_id"] for n in out] == ["EDGE", "LAST"]


def test_catalystのrunで保存され_2回動かしても増えない():
    """受け入れ条件: dedupe_key で、2 回動かしても通知は増えない。"""
    db = make_db(large=[holding("2026-12-08T10:00:00+09:00", is_activist=False)])
    db.tables["financial_statements"] = [fs("2026-12-08")]
    catalyst.run(db, DATE, "")
    catalyst.run(db, DATE, "")
    types = sorted(n["type"] for n in db.tables["notifications"])
    assert types == ["disclosure_earnings", "disclosure_large_holding"]


def test_通知設定でオフの種類は作られない():
    """受け入れ条件: 各種類がオフのとき、その種類の通知は作られない。"""
    db = make_db(large=[holding("2026-12-08T10:00:00+09:00", is_activist=False)])
    db.tables["financial_statements"] = [fs("2026-12-08")]
    db.tables["notification_rules"] = [
        {"user_id": "u1", "type": "disclosure_earnings", "enabled": False, "priority": "mid"}
    ]
    catalyst.run(db, DATE, "")
    assert [n["type"] for n in db.tables["notifications"]] == ["disclosure_large_holding"]
