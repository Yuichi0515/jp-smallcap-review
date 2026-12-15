"""notify.alert のテスト（HTTP・認証・Supabase は偽物）。"""

import json

import httpx

from jpsc.notify import alert
from jpsc.notify.alert import build_pushes

SA = json.dumps({"project_id": "demo-proj", "private_key": "secret-key-value"})


class _Query:
    def __init__(self, data):
        self.data = data

    def select(self, *_):
        return self

    def execute(self):
        return self


class FakeDb:
    def __init__(self, devices):
        self.devices = devices

    def table(self, _name):
        return _Query(self.devices)


def devices(n):
    return [{"id": i, "fcm_token": f"t{i}"} for i in range(n)]


def test_端末2台のとき2通作る():
    """受け入れ条件: 端末 2 台のとき 2 通。本文に URL を入れない。"""
    pushes = build_pushes("Batch daily", devices(2))
    assert len(pushes) == 2
    assert pushes[0]["title"] == "日次処理が失敗しました"
    assert pushes[0]["body"] == "Batch daily が失敗しました。前日のデータを表示しています"


def test_端末0台のとき0通():
    """受け入れ条件: 端末 0 台のとき 0 通。"""
    assert build_pushes("Batch daily", []) == []


def test_鍵が無ければ飛ばして0(capsys):
    """受け入れ条件: 鍵が無いときは飛ばして終了コード 0。"""
    assert alert.run(FakeDb(devices(1)), "w", "u", "") == 0
    assert "Firebase の鍵が無いため送信を飛ばしました" in capsys.readouterr().out


def test_送信すると端末の数だけ送る(capsys):
    """受け入れ条件: 登録済みのすべての端末に 1 通ずつ送る。URL はログのみ。"""
    sent = []

    def handler(request):
        sent.append(json.loads(request.content))
        return httpx.Response(200)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    code = alert.run(FakeDb(devices(2)), "W", "https://x/run/1", SA, client, lambda _sa: "tok")
    assert code == 0
    assert len(sent) == 2
    assert "https://x/run/1" not in sent[0]["message"]["notification"]["body"]
    out = capsys.readouterr()
    assert "secret-key-value" not in out.out + out.err


def test_送信が失敗しても0(capsys):
    """受け入れ条件: 送信が失敗しても終了コード 0。"""
    client = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500)))
    assert alert.run(FakeDb(devices(1)), "W", "u", SA, client, lambda _sa: "tok") == 0
    assert "HTTP 500" in capsys.readouterr().err


def test_トークン取得に失敗しても0():
    """受け入れ条件: 認証に失敗しても終了コード 0。"""

    def boom(_sa):
        raise RuntimeError("x")

    assert alert.run(FakeDb(devices(1)), "W", "u", SA, None, boom) == 0
