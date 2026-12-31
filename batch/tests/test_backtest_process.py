"""過去検証の依頼の処理（issue #251）の単体テスト。Supabase は偽物。"""

from __future__ import annotations

import datetime as dt

import pytest

from jpsc.backtest import run as bt_run

DATES = [f"2026-01-{d:02d}" for d in range(5, 10)]  # 5 営業日
TRAIN = DATES[:2]
TEST = DATES[2:]
JST = dt.timezone(dt.timedelta(hours=9))
NOW = dt.datetime(2026, 2, 2, 12, 0, tzinfo=JST)


class Result:
    def __init__(self, data):
        self.data = data


class Query:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.rng, self.lim, self.sort = [], None, None, []
        self.op, self.payload = "select", None

    select = lambda self, *_a, **_k: self

    def eq(self, k, v):
        return self._f(k, "eq", v)

    def gte(self, k, v):
        return self._f(k, "gte", v)

    def lte(self, k, v):
        return self._f(k, "lte", v)

    def _f(self, k, op, v):
        self.filters.append((k, op, v))
        return self

    def order(self, k, desc=False):
        self.sort.append(k)
        return self

    def range(self, a, b):
        self.rng = (a, b)
        return self

    limit = lambda self, n: setattr(self, "lim", n) or self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def upsert(self, rows, **_k):
        self.op, self.payload = "upsert", rows
        return self

    def _match(self, rows):
        ops = {"eq": lambda a, b: a == b, "gte": lambda a, b: a >= b, "lte": lambda a, b: a <= b}
        for k, op, v in self.filters:
            rows = [r for r in rows if ops[op](r[k], v)]
        return rows

    def execute(self):
        rows = self.db.tables.setdefault(self.name, [])
        if self.op == "update":
            hit = self._match(rows)
            for r in hit:
                r.update(self.payload)
            return Result(hit)
        if self.op == "upsert":
            rows.extend(self.payload)
            return Result(self.payload)
        out = self._match(rows)
        for k in reversed(self.sort):
            out = sorted(out, key=lambda r: r.get(k) or "")
        if self.rng:
            out = out[self.rng[0] : self.rng[1] + 1]
        if self.lim is not None:
            out = out[: self.lim]
        return Result([dict(r) for r in out])


class FakeSupabase:
    def __init__(self, tables):
        # 分割が無いので、調整後の終値は元の終値と同じ
        self.tables = {"adjusted_prices": tables["daily_prices"], **tables}

    def table(self, name):
        return Query(self, name)


def _metric(date, code):
    a = {"metric_date": date, "code": code, "market_cap": 5e9, "avg_turnover_20d": 5e7}
    b = {"pbr": 1.0, "psr": 1.0, "growth_rate": 0.5, "op_growth": 0.3, "temperature": "普通"}
    return a | b | {"net_cash_ratio": 0.8, "dividend_yield": 0.02, "flags": []}


def _db(requests, with_metrics=True):
    return FakeSupabase(
        {
            "backtests": requests,
            "stocks": [{"code": "1111", "market": "グロース"}],
            "metrics_daily": [_metric(d, "1111") for d in DATES] if with_metrics else [],
            "daily_prices": [
                {"code": "1111", "trade_date": d, "close": 1000 + 10 * i}
                for i, d in enumerate(DATES)
            ],
            "index_prices": [
                {"index_code": "TOPIX", "trade_date": d, "close": 2000} for d in DATES
            ],
            "screening_conditions": [{"id": "c1", "version": 3}],
            "notification_rules": [],
            "notifications": [],
        }
    )


def _request(rid="b1", condition_id="c1", requested_at="2026-02-01"):
    a = {"id": rid, "user_id": "u1", "strategy": "endo", "condition_id": condition_id}
    b = {"params": {"universe": {"min_price_days": 1}}, "status": "requested"}
    c = {"train_from": TRAIN[0], "train_to": TRAIN[-1], "test_from": TEST[0], "test_to": TEST[-1]}
    return a | b | c | {"requested_at": requested_at}


@pytest.fixture(autouse=True)
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(bt_run.send, "run", lambda *a, **k: calls.append(a) or 0)
    return calls


def test_成功すると結果を保存してdoneにし完了を通知する(sent, monkeypatch):
    """条件: running にしてから execute、results を保存して done・finished_at、backtest_done 通知を送る。"""
    db = _db([_request()])
    real, seen = bt_run.execute, []

    def spy(supabase, bt):
        seen.append(db.tables["backtests"][0]["status"])
        return real(supabase, bt)

    monkeypatch.setattr(bt_run, "execute", spy)
    assert bt_run.run(db, "", now=NOW) == 0
    assert seen == ["running"]
    bt = db.tables["backtests"][0]
    assert bt["status"] == "done"
    assert set(bt["results"]) == {"train", "test"}
    assert bt["finished_at"]
    (n,) = db.tables["notifications"]
    assert n["type"] == "backtest_done" and n["priority"] == "low"
    assert n["dedupe_key"] == "backtest_done:b1" and n["user_id"] == "u1"
    assert n["title"].startswith("過去検証が終わりました（遠藤流 v3、確認用 20 日 ")
    assert len(sent) == 1


def test_失敗の理由を標準エラーにも出す(monkeypatch, capsys):
    """条件: process は失敗したとき「過去検証 <id>: 失敗（<error>）」を標準エラーに出す。"""

    def boom(supabase, bt):
        raise RuntimeError("x" * 500)

    monkeypatch.setattr(bt_run, "execute", boom)
    db = _db([_request("b1", requested_at="2026-02-01")])
    assert bt_run.run(db, "", now=NOW) == 1
    err = capsys.readouterr().err
    assert f"過去検証 b1: 失敗（RuntimeError: {'x' * 200}）" in err
    assert "x" * 201 not in err


def test_例外ならfailedにして次の依頼に進み終了コード1(monkeypatch):
    """条件: 例外は failed・error に型名と先頭 200 文字、次の依頼へ進み、失敗があれば 1。"""
    real = bt_run.execute

    def boom(supabase, bt):
        if bt["id"] == "b1":
            raise RuntimeError("x" * 500)
        return real(supabase, bt)

    monkeypatch.setattr(bt_run, "execute", boom)
    db = _db([_request("b1", requested_at="2026-02-01"), _request("b2", None, "2026-02-02")])
    assert bt_run.run(db, "", now=NOW) == 1
    b1, b2 = db.tables["backtests"]
    assert b1["status"] == "failed"
    assert b1["error"] == "RuntimeError: " + "x" * 200
    assert b2["status"] == "done"
    titles = {n["dedupe_key"]: n["title"] for n in db.tables["notifications"]}
    assert titles["backtest_done:b1"] == "過去検証が失敗しました（遠藤流 v3）"
    assert titles["backtest_done:b2"].startswith("過去検証が終わりました（遠藤流、確認用")


def test_指標が無い期間はfailedで案内を出す():
    """条件: NoMetricsError は error にその文面を入れ、失敗の通知を作る。"""
    db = _db([_request()], with_metrics=False)
    assert bt_run.run(db, "", now=NOW) == 1
    bt = db.tables["backtests"][0]
    assert bt["status"] == "failed"
    assert bt["error"] == bt_run.NO_METRICS
    assert db.tables["notifications"][0]["title"] == "過去検証が失敗しました（遠藤流 v3）"


def test_確認用の平均が無いときは破線を出す():
    """条件: 確認用 20 日の平均が null なら「確認用 20 日 —」。"""
    bt = _request()
    results = {"test": {"horizons": {20: {"avg_return": None}}}}
    n = bt_run.build_notification(bt, 3, results)
    assert n["title"] == "過去検証が終わりました（遠藤流 v3、確認用 20 日 —）"
    results = {"test": {"horizons": {20: {"avg_return": 0.021}}}}
    assert "確認用 20 日 +2.1%" in bt_run.build_notification(bt, 3, results)["title"]


def test_2回動かしてもdoneの依頼はやり直さない(monkeypatch):
    """条件: 2 回動かしても done の依頼を再実行せず、通知も重ねない。"""
    db = _db([_request()])
    bt_run.run(db, "", now=NOW)
    monkeypatch.setattr(bt_run, "execute", lambda *a: pytest.fail("再実行された"))
    assert bt_run.run(db, "", now=NOW) == 0
    assert len(db.tables["notifications"]) == 1


def test_1回に処理するのは古い順に最大3件():
    """条件: requested を古い順に最大 3 件処理する。"""
    reqs = [_request(f"b{i}", requested_at=f"2026-02-0{i}") for i in (5, 4, 3, 2, 1)]
    db = _db(reqs)
    bt_run.run(db, "", now=NOW)
    assert sorted(r["id"] for r in reqs if r["status"] == "done") == ["b1", "b2", "b3"]


def test_通知設定で切った種類は通知しない(sent):
    """条件: 通知設定（apply_rules）を反映する。"""
    db = _db([_request()])
    db.tables["notification_rules"].append(
        {"user_id": "u1", "type": "backtest_done", "enabled": False, "priority": "low"}
    )
    assert bt_run.run(db, "", now=NOW) == 0
    assert db.tables["notifications"] == []
    assert sent == []


def test_check_は依頼の有無を出して終了コード0(capsys, tmp_path, monkeypatch):
    """条件: --check は あり/なし を出し終了コード 0、GITHUB_OUTPUT に pending を書く。"""
    out = tmp_path / "out"
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))
    assert bt_run.check(_db([_request()])) == 0
    assert bt_run.check(_db([])) == 0
    assert capsys.readouterr().out.split() == ["あり", "なし"]
    assert out.read_text().split() == ["pending=true", "pending=false"]


@pytest.mark.parametrize(
    ("hour", "minute", "busy"),
    [(17, 59, False), (18, 0, True), (19, 59, True), (20, 0, False)],
)
def test_18時から20時は処理しない(hour, minute, busy, capsys, monkeypatch):
    """条件: 日本時間 18:00〜20:00 は依頼を処理せず案内を出して終了コード 0。"""
    db = _db([_request()])
    now = dt.datetime(2026, 2, 2, hour, minute, tzinfo=JST)
    assert bt_run.run(db, "", now=now) == 0
    assert (db.tables["backtests"][0]["status"] == "requested") is busy
    assert (bt_run.BUSY_MESSAGE in capsys.readouterr().out) is busy
