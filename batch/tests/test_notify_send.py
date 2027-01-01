"""notify.send のテスト（HTTP・認証・Supabase は偽物）。"""

import json
from pathlib import Path

import httpx
import pytest
from test_notify_run import FakeSupabase, Result

from jpsc.notify import send
from jpsc.notify.send import bundle

EXPECTED = json.loads(
    (Path(__file__).parent / "expected" / "m4_notifications.json").read_text(encoding="utf-8")
)
DATE = "2026-12-10"
SA = json.dumps({"project_id": "demo-proj", "private_key": "secret-key-value"})


@pytest.mark.parametrize("case", EXPECTED["bundle_cases"], ids=lambda c: c["name"][:2])
def test_bundle_は期待値どおり(case):
    """受け入れ条件: bundle が bundle_cases の全 4 例で expected と一致する。"""
    i = case["input"]
    assert bundle(i["date"], i["devices"], i["notifications"]) == case["expected"]


def make_db(devices, notifications):
    """update と delete に対応した Supabase の偽物。"""
    db = FakeSupabase({"devices": devices, "notifications": notifications})
    base_table = db.table

    def table(name):
        q = base_table(name)
        orig_execute = q.execute

        def update(values):
            q.pending = ("update", values)
            return q

        def delete():
            q.pending = ("delete", None)
            return q

        def execute():
            pending = getattr(q, "pending", None)
            rows = orig_execute().data
            if pending is None:
                return Result(rows)
            kind, values = pending
            for r in rows:
                if kind == "update":
                    r.update(values)
                else:
                    db.tables[name].remove(r)
            return Result(rows)

        q.update, q.delete, q.execute = update, delete, execute
        return q

    db.table = table
    return db


def notif(key, priority, title):
    return {
        "id": key,
        "dedupe_key": key,
        "priority": priority,
        "title": title,
        "body": "本文",
        "notify_date": DATE,
        "sent_at": None,
    }


def make_notes():
    return [notif("a", "high", "A"), notif("b", "high", "B"), notif("c", "mid", "C")]


def make_client(status_of):
    posts = []

    def handler(request):
        body = json.loads(request.content)
        posts.append(body)
        assert str(request.url) == "https://fcm.googleapis.com/v1/projects/demo-proj/messages:send"
        assert request.headers["Authorization"] == "Bearer tok"
        return httpx.Response(status_of(body["message"]["token"]))

    return httpx.Client(transport=httpx.MockTransport(handler)), posts


def test_高2件と中1件なら1端末あたり3回送り_sent_at_を更新する():
    """受け入れ条件: FCM への POST が 1 端末あたり 3 回になり、sent_at が更新される。"""
    db = make_db([{"id": "d1", "fcm_token": "t1"}], make_notes())
    client, posts = make_client(lambda t: 200)
    assert send.run(db, DATE, SA, client, lambda sa: "tok") == 0
    assert len(posts) == 3
    assert posts[0] == {"message": {"token": "t1", "notification": {"title": "A", "body": "本文"}}}
    assert all(n["sent_at"] is not None for n in db.tables["notifications"])


def test_鍵が空なら送らず終了コード0(capsys):
    """受け入れ条件: FIREBASE_SERVICE_ACCOUNT が空なら送信を飛ばして 0 で終わる。"""
    db = make_db([{"id": "d1", "fcm_token": "t1"}], make_notes())
    assert send.run(db, DATE, "") == 0
    assert "Firebase の鍵が無いため送信を飛ばしました" in capsys.readouterr().out
    assert all(n["sent_at"] is None for n in db.tables["notifications"])


def test_端末が0台なら送らず_sent_at_も変えない():
    """受け入れ条件: 端末が 0 台なら何も送らず sent_at も変えない。"""
    db = make_db([], make_notes())
    client, posts = make_client(lambda t: 200)
    assert send.run(db, DATE, SA, client, lambda sa: "tok") == 0
    assert posts == []
    assert all(n["sent_at"] is None for n in db.tables["notifications"])


def test_404の端末は削除し_他のエラーは終了コード1(capsys):
    """受け入れ条件: 404 の端末は devices から削除、それ以外のエラーは最後に終了コード 1。"""
    devices = [{"id": "d1", "fcm_token": "gone"}, {"id": "d2", "fcm_token": "bad"}]
    db = make_db(devices, make_notes())
    client, _ = make_client(lambda t: 404 if t == "gone" else 500)
    assert send.run(db, DATE, SA, client, lambda sa: "tok") == 1
    assert [d["id"] for d in db.tables["devices"]] == ["d2"]
    out = capsys.readouterr()
    assert "secret-key-value" not in out.out + out.err
    assert all(n["sent_at"] is None for n in db.tables["notifications"])


def test_振り返りと改善提案はまとめず1通ずつ送り_画面を開く印を付ける():
    review = {**notif("r", "low", "週次の振り返りの日"), "type": "review_due"}
    proposal = {**notif("p", "low", "月次の改善提案の日"), "type": "proposal_due"}
    db = make_db([{"id": "d1", "fcm_token": "t1"}], [notif("c", "mid", "C"), review, proposal])
    client, posts = make_client(lambda t: 200)
    assert send.run(db, DATE, SA, client, lambda sa: "tok") == 0
    assert [p["message"]["notification"]["title"] for p in posts] == [
        "C",
        "週次の振り返りの日",
        "月次の改善提案の日",
    ]
    assert [p["message"].get("data") for p in posts] == [
        None,
        {"open": "reviews"},
        {"open": "proposals"},
    ]
    assert all(n["sent_at"] is not None for n in db.tables["notifications"])
