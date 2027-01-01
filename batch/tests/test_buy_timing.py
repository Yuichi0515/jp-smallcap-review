"""buy_timing（購入計画の買いどきの通知）のテスト。Supabase は偽のクライアント。"""

import pytest
from test_catalyst import DATE, FakeQuery, FakeSupabase, make_db

from jpsc import catalyst
from jpsc.buy_timing import buy_timing_notifications, cancel_expired_steps


class Query(FakeQuery):
    def update(self, values):
        self.values = values
        return self

    def execute(self):
        res = super().execute()
        for r in res.data if hasattr(self, "values") else []:
            r.update(self.values)
        return res


class Db(FakeSupabase):
    def table(self, name):
        return Query(self, name)


def step(**kw):
    row = {
        "id": "s1",
        "user_id": "u1",
        "plan_id": "p1",
        "position": 2,
        "when_kind": "price_below",
        "price": 900,
        "max_price": 1050,
        "qty": 37,
        "order_kind": "market",
        "valid_until": DATE,
        "status": "waiting",
    }
    return {**row, **kw}


def plan(close=900.0, **kw):
    row = {"id": "p1", "code": "13010", "name": "極洋", "status": "planned", "close": close}
    return {**row, "entry_price": 950, "stop_loss_pct": 20, **kw}


def notify(s, p):
    return buy_timing_notifications(Db({"plan_steps": [s]}), "u1", [p], DATE)


def test_終値が決めた値段ちょうどなら_成行の株数つきで知らせる():
    (n,) = notify(step(), plan())
    assert (n["type"], n["priority"], n["code"]) == ("buy_timing", "high", "13010")
    assert n["title"] == "極洋（13010）計画の 2 回目の値段になりました"
    assert n["body"] == (
        "終値 900 円、買う値段 900 円以下。"
        "買うなら、翌営業日の朝 7 時までに成行で 37 株を注文してください"
    )
    assert n["dedupe_key"] == f"buy_timing:s1:{DATE}"


def test_指値の段階は約定の確認を促す():
    (n,) = notify(step(order_kind="limit", qty=100), plan(899.0))
    assert n["body"].endswith("900 円の指値が約定したかを確かめてください")


@pytest.mark.parametrize(
    ("s", "p"),
    [
        (step(), plan(900.1)),
        (step(status="done"), plan()),
        (step(status="cancelled"), plan()),
        (step(when_kind="now"), plan()),
        (step(when_kind="after_earnings"), plan()),
        (step(valid_until="2026-12-09"), plan()),
        (step(max_price=890), plan()),
        (step(plan_id="other"), plan()),
        (step(user_id="u2"), plan()),
        # 保有の損切りライン（760 円）を割った日は、買い増しを勧めない
        (step(), plan(759.0, status="holding")),
    ],
)
def test_買いどきでなければ知らせない(s, p):
    assert notify(s, p) == []


def test_期限を過ぎた段階だけを取りやめにする():
    db = Db({"plan_steps": [step(id="a", valid_until="2026-12-09"), step(id="b")]})
    assert cancel_expired_steps(db, "u1", DATE) == 1
    assert [s["status"] for s in db.tables["plan_steps"]] == ["cancelled", "waiting"]
    assert cancel_expired_steps(db, "u1", DATE) == 0


def test_日次の処理で保存され_同じ日に2回動いても1件():
    db = Db(make_db().tables)
    db.tables["plans"][0].update(id="p1", stop_loss_pct=20)
    db.tables["adjusted_prices"][0]["close"] = 880.0
    db.tables["plan_steps"] = [step()]
    assert catalyst.run(db, DATE, "") == 0
    assert catalyst.run(db, DATE, "") == 0
    assert [n["type"] for n in db.tables["notifications"]] == ["buy_timing"]
