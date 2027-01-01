"""仮説の破棄条件の通知（hypothesis_break）のテスト。Supabase は偽のクライアント。"""

from test_catalyst import FakeSupabase

from jpsc import catalyst
from jpsc.hypothesis_break import hypothesis_break_notifications

DATE = "2026-12-10"
PREV = "2026-12-09"


def make_db(status="open", today=None, prev=None, rules=None):
    metrics = []
    if today is not None:
        metrics.append(
            {"code": "12340", "metric_date": DATE, "op_growth": None, "flags": [], **today}
        )
    if prev is not None:
        metrics.append(
            {"code": "12340", "metric_date": PREV, "op_growth": None, "flags": [], **prev}
        )
    return FakeSupabase(
        {
            "stocks": [{"code": "12340", "name": "テスト"}],
            "hypotheses": [
                {
                    "id": "h1",
                    "user_id": "u1",
                    "code": "12340",
                    "status": status,
                    "created_at": "2026-01-01T00:00:00+09:00",
                }
            ],
            "metrics_daily": metrics,
            "plans": [],
            "adjusted_prices": [],
            "large_holdings": [],
            "edinet_documents": [],
            "metrics_edinet_daily": [],
            "financial_statements": [],
            "notification_rules": rules or [],
            "notifications": [],
        }
    )


def test_営業減益で通知が1件作られる():
    """受け入れ条件: 前の op_growth が 0 以上で対象日が 0 未満なら high の通知が 1 件。"""
    db = make_db(today={"op_growth": -0.125}, prev={"op_growth": 0.05})
    items = hypothesis_break_notifications(db, "u1", DATE)
    assert len(items) == 1
    n = items[0]
    assert (n["type"], n["priority"], n["code"]) == ("hypothesis_break", "high", "12340")
    assert n["title"] == "テスト: 仮説の破棄条件に触れました（営業減益 -12.5%）"


def test_前の営業成長がnullでも営業減益を通知する():
    """受け入れ条件: 前の行の op_growth が null でも対象日が 0 未満なら通知する。"""
    db = make_db(today={"op_growth": -0.1}, prev={"op_growth": None})
    assert len(hypothesis_break_notifications(db, "u1", DATE)) == 1


def test_前の行がすでに営業減益なら通知しない():
    """受け入れ条件: 前の行の op_growth がすでに 0 未満のときは通知が作られない。"""
    db = make_db(today={"op_growth": -0.2}, prev={"op_growth": -0.1})
    assert hypothesis_break_notifications(db, "u1", DATE) == []


def test_新しい旗ごとに通知が作られる():
    """受け入れ条件: 前の行に無かった旗ごとに、表示名つきの通知が作られる。"""
    db = make_db(
        today={"flags": ["burning_cash", "no_return", "op_loss_streak"]}, prev={"flags": []}
    )
    titles = [n["title"] for n in hypothesis_break_notifications(db, "u1", DATE)]
    assert titles == [
        "テスト: 仮説の破棄条件に触れました（営業 CF が 2 期連続マイナス）",
        "テスト: 仮説の破棄条件に触れました（還元なし）",
        "テスト: 仮説の破棄条件に触れました（営業赤字の連続）",
    ]


def test_前の行にすでにある旗は通知しない():
    """受け入れ条件: 前の行にすでに同じ旗があるときは通知が作られない。"""
    db = make_db(today={"flags": ["no_return"]}, prev={"flags": ["no_return"]})
    assert hypothesis_break_notifications(db, "u1", DATE) == []


def test_対象日の行が無い銘柄は判定しない():
    """受け入れ条件: 対象日の行が無い銘柄は判定しない。"""
    db = make_db(today=None, prev={"op_growth": 0.1})
    assert hypothesis_break_notifications(db, "u1", DATE) == []


def test_open以外の仮説は通知しない():
    """受け入れ条件: confirmed・rejected・closed の仮説の銘柄では通知が作られない。"""
    for status in ("confirmed", "rejected", "closed"):
        db = make_db(status=status, today={"op_growth": -0.1}, prev={"op_growth": 0.1})
        assert hypothesis_break_notifications(db, "u1", DATE) == []


def test_detailとdedupe_keyの形():
    """受け入れ条件: detail に hypothesis_id と op_growth・flag、dedupe_key は決まった形。"""
    db = make_db(today={"op_growth": -0.1, "flags": ["no_return"]}, prev={"op_growth": 0.1})
    a, b = hypothesis_break_notifications(db, "u1", DATE)
    assert a["detail"] == {"hypothesis_id": "h1", "op_growth": -0.1}
    assert a["dedupe_key"] == f"hypothesis_break:h1:op_decline:{DATE}"
    assert b["detail"] == {"hypothesis_id": "h1", "flag": "no_return"}
    assert b["dedupe_key"] == f"hypothesis_break:h1:no_return:{DATE}"


def test_2回動かしても通知は1件のまま():
    """受け入れ条件: catalyst.run を 2 回動かしても通知は 1 件。"""
    db = make_db(today={"op_growth": -0.1}, prev={"op_growth": 0.1})
    catalyst.run(db, DATE, "")
    catalyst.run(db, DATE, "")
    saved = db.tables["notifications"]
    assert [n["type"] for n in saved] == ["hypothesis_break"]


def test_通知設定でオフなら作られない():
    """受け入れ条件: hypothesis_break がオフのときは通知が作られない。"""
    rules = [{"user_id": "u1", "type": "hypothesis_break", "enabled": False, "priority": "high"}]
    db = make_db(today={"op_growth": -0.1}, prev={"op_growth": 0.1}, rules=rules)
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []
