"""決算発表予定の通知（earnings_date）のテスト。J-Quants は偽物、Supabase は test_catalyst の偽物。"""

import httpx
from test_catalyst import FakeSupabase

from jpsc import catalyst
from jpsc.jquants import JQuantsClient, JQuantsConfig

DATE = "2026-12-18"  # 金曜
CAL = [
    {"Date": "2026-12-19", "HolDiv": "0"},
    {"Date": "2026-12-20", "HolDiv": "0"},
    {"Date": "2026-12-21", "HolDiv": "1"},
    {"Date": "2026-12-22", "HolDiv": "1"},
]
ROW = {
    "PubDate": "2026-12-18",
    "SchDate": "2026-12-21",
    "FQName": "2Q",
    "Code": "12340",
    "CoName": "テスト",
}


def make_jq(rows, status=200, calls=None):
    def handler(req):
        if calls is not None:
            calls.append((req.url.path, dict(req.url.params)))
        if status != 200:
            return httpx.Response(status, text="error")
        if req.url.path.endswith("/markets/calendar"):
            return httpx.Response(200, json={"data": CAL})
        return httpx.Response(200, json={"data": rows})

    http = httpx.Client(transport=httpx.MockTransport(handler))
    return JQuantsClient(JQuantsConfig("k", "light"), http=http, sleep=lambda s: None)


def make_db(rules=None):
    return FakeSupabase(
        {
            "edinet_documents": [],
            "plans": [{"user_id": "u1", "code": "12340", "status": "planned", "entry_price": 1.0}],
            "stocks": [{"code": "12340", "name": "テスト"}],
            "adjusted_prices": [{"code": "12340", "trade_date": DATE, "close": 100.0}],
            "large_holdings": [],
            "metrics_edinet_daily": [],
            "financial_statements": [],
            "notification_rules": rules or [],
            "notifications": [],
        }
    )


def test_監視中の銘柄の決算発表予定で通知が1件作られる():
    """受け入れ条件: 12340 が SchDate 2026-12-21・2Q で返ると earnings_date / mid の通知が 1 件。"""
    db = make_db()
    assert catalyst.run(db, DATE, "", jq=make_jq([ROW])) == 0
    saved = db.tables["notifications"]
    assert len(saved) == 1
    n = saved[0]
    assert (n["type"], n["priority"], n["code"]) == ("earnings_date", "mid", "12340")
    assert n["title"] == "テスト: 12/21（月）に決算発表予定（2Q）"
    assert n["dedupe_key"] == "earnings_date:12340:2026-12-21"


def test_次の営業日を予定日にして決算発表予定を1回だけ呼ぶ():
    """受け入れ条件: 2026-12-18 の次の営業日 2026-12-21 を scheduled_date にする。"""
    calls = []
    catalyst.run(make_db(), DATE, "", jq=make_jq([ROW], calls=calls))
    earnings = [c for c in calls if c[0].endswith("/fins/earnings-date")]
    assert earnings == [("/v2/fins/earnings-date", {"scheduled_date": "2026-12-21"})]


def test_監視も保有もしていない銘柄は通知されない():
    """受け入れ条件: 計画に無い銘柄は通知されない。"""
    other = {**ROW, "Code": "99990", "CoName": "他社"}
    db = make_db()
    catalyst.run(db, DATE, "", jq=make_jq([other]))
    assert db.tables["notifications"] == []


def test_2回動かしても通知は1件のまま():
    """受け入れ条件: dedupe_key が同じなので 2 回動かしても 1 件。"""
    db = make_db()
    catalyst.run(db, DATE, "", jq=make_jq([ROW]))
    catalyst.run(db, DATE, "", jq=make_jq([ROW]))
    assert len(db.tables["notifications"]) == 1


def test_通知設定でオフなら作られない():
    """受け入れ条件: earnings_date が enabled=false のとき通知は作られない。"""
    rules = [{"user_id": "u1", "type": "earnings_date", "enabled": False, "priority": "mid"}]
    db = make_db(rules)
    catalyst.run(db, DATE, "", jq=make_jq([ROW]))
    assert db.tables["notifications"] == []


def test_キーが無いときは飛ばして理由を出し終了コードは0(monkeypatch, capsys):
    """受け入れ条件: JQUANTS_API_KEY が無いと決算発表予定だけ飛ばす。キーの値は出さない。"""
    monkeypatch.delenv("JQUANTS_API_KEY", raising=False)
    db = make_db()
    assert catalyst.run(db, DATE, "") == 0
    out = capsys.readouterr().out
    assert "決算発表予定の通知を飛ばします" in out
    assert db.tables["notifications"] == []


def test_J_Quantsが5xxでも他のカタリスト通知は作られ終了コードは0(capsys):
    """受け入れ条件: J-Quants が 5xx のとき決算発表予定だけ飛ばし、ほかの通知は作る。"""
    db = make_db()
    db.tables["large_holdings"] = [
        {
            "doc_id": "S1",
            "code": "12340",
            "filer_name": "ファンド",
            "ratio": 0.07,
            "ratio_prev": None,
            "purpose": None,
            "filed_at": "2026-12-17T10:00:00+09:00",
            "is_activist": True,
        }
    ]
    assert catalyst.run(db, DATE, "", jq=make_jq([], status=503)) == 0
    assert [n["type"] for n in db.tables["notifications"]] == ["catalyst_activist"]
    assert "決算発表予定の通知を飛ばします" in capsys.readouterr().out
