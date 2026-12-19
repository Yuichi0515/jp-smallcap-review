"""catalyst（アクティビストの参入と清原流の判定変化の通知）のテスト。Supabase は偽のクライアント。"""

import copy
from types import SimpleNamespace

from jpsc import catalyst

DATE = "2026-12-10"
REALISTIC = "realistic_0_5x"


class Result:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.desc, self.key, self.lim, self.rows = [], False, None, None, None

    def select(self, cols):
        return self

    def _filter(op):
        def add(self, k, v):
            self.filters.append((k, op, v))
            return self

        return add

    eq, lt, lte, gte, in_ = (
        _filter("eq"),
        _filter("lt"),
        _filter("lte"),
        _filter("gte"),
        _filter("in"),
    )

    def order(self, k, desc=False):
        self.key, self.desc = k, desc
        return self

    def limit(self, n):
        self.lim = n
        return self

    def upsert(self, rows, on_conflict=None, ignore_duplicates=False):
        self.rows = rows
        return self

    def execute(self):
        table = self.db.tables.setdefault(self.name, [])
        if self.rows is not None:
            new = []
            for r in self.rows:
                if any(
                    t["user_id"] == r["user_id"] and t["dedupe_key"] == r["dedupe_key"]
                    for t in table
                ):
                    continue
                table.append(r)
                new.append(r)
            return Result(new)
        ops = {
            "eq": lambda a, b: a == b,
            "lt": lambda a, b: a < b,
            "lte": lambda a, b: a <= b,
            "gte": lambda a, b: a >= b,
            "in": lambda a, b: a in b,
        }
        rows = [r for r in table if all(ops[op](r[k], v) for k, op, v in self.filters)]
        if self.key:
            rows.sort(key=lambda r: r[self.key], reverse=self.desc)
        return Result(rows[: self.lim] if self.lim is not None else rows)


class FakeSupabase:
    def __init__(self, tables):
        self.tables = tables
        self.auth = SimpleNamespace(
            admin=SimpleNamespace(list_users=lambda: [SimpleNamespace(id="u1")])
        )

    def table(self, name):
        return FakeQuery(self, name)


def holding(filed_at, is_activist=True, code="13010", doc_id="S100A"):
    return {
        "doc_id": doc_id,
        "code": code,
        "filer_name": "ストラテジックキャピタル",
        "ratio": 0.0712,
        "ratio_prev": 0.05,
        "purpose": "純投資及び状況に応じて経営陣への助言",
        "filed_at": filed_at,
        "is_activist": is_activist,
    }


def make_db(status="planned", large=None, metrics=None, docs=None):
    return FakeSupabase(
        {
            "edinet_documents": docs or [],
            "stocks": [{"code": "13010", "name": "極洋"}],
            "plans": [{"user_id": "u1", "code": "13010", "status": status, "entry_price": 1000.0}],
            "daily_prices": [{"code": "13010", "trade_date": DATE, "close": 1200.0}],
            "large_holdings": large if large is not None else [],
            "metrics_edinet_daily": metrics or [],
            "metrics_daily": [],
            "candidates": [],
            "notification_rules": [],
            "notifications": [],
        }
    )


def level(date, value):
    return {"code": "13010", "metric_date": date, "kiyohara_level": value}


def test_監視中の銘柄のアクティビスト報告で高優先度の通知が1件作られる(capsys):
    """受け入れ条件: 2 日前提出の is_activist 報告で catalyst_activist / high の通知が 1 件。"""
    db = make_db(large=[holding("2026-12-08T10:00:00+09:00")])
    assert catalyst.run(db, DATE, "") == 0
    saved = db.tables["notifications"]
    assert len(saved) == 1
    n = saved[0]
    assert (n["type"], n["priority"], n["code"]) == ("catalyst_activist", "high", "13010")
    assert "ストラテジックキャピタル" in n["title"] and "7.12%" in n["title"]
    assert "極洋" in n["title"]
    assert n["dedupe_key"] == "catalyst_activist:S100A"
    assert "5%" in n["body"] and "純投資" in n["body"]
    assert "通知を 1 件作りました" in capsys.readouterr().out


def test_同じ書類で2回実行しても通知は1件のまま():
    """受け入れ条件: 同じ書類で 2 回実行しても通知は 1 件。"""
    db = make_db(large=[holding("2026-12-08T10:00:00+09:00")])
    catalyst.run(db, DATE, "")
    catalyst.run(db, DATE, "")
    assert len(db.tables["notifications"]) == 1


def test_提出が5日前なら通知されない():
    """受け入れ条件: 提出が対象日の 5 日前のときは通知が作られない（4 日前は作られる）。"""
    db = make_db(large=[holding("2026-12-05T23:59:00+09:00")])
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []
    db = make_db(large=[holding("2026-12-06T00:00:00+09:00")])
    catalyst.run(db, DATE, "")
    assert len(db.tables["notifications"]) == 1


def test_アクティビストでない報告は通知されない():
    """受け入れ条件: is_activist が false の大量保有報告では通知が作られない。"""
    db = make_db(large=[holding("2026-12-08T10:00:00+09:00", is_activist=False)])
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []


def test_計画が無い銘柄とclosedの銘柄は対象外():
    """受け入れ条件: 計画が無い銘柄と closed の計画の銘柄では通知が作られない。"""
    other = holding("2026-12-08T10:00:00+09:00", code="99990")
    db = make_db(large=[other])
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []
    db = make_db(status="closed", large=[holding("2026-12-08T10:00:00+09:00")])
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []


def test_前がnullで現実的0_5倍超えに入ると中優先度の通知が1件():
    """受け入れ条件: 前が null、対象日が現実的な 0.5 倍超えなら catalyst_kiyohara_realistic / mid。"""
    db = make_db(metrics=[level(DATE, REALISTIC)])
    catalyst.run(db, DATE, "")
    saved = db.tables["notifications"]
    assert len(saved) == 1
    assert (saved[0]["type"], saved[0]["priority"], saved[0]["code"]) == (
        "catalyst_kiyohara_realistic",
        "mid",
        "13010",
    )
    assert saved[0]["dedupe_key"] == f"catalyst_kiyohara_realistic:13010:{DATE}"


def test_現実的0_5倍超えから外れても通知が1件作られる():
    """受け入れ条件: 逆に外れたときも 1 件作られる。"""
    db = make_db(metrics=[level("2026-12-09", REALISTIC), level(DATE, "none")])
    catalyst.run(db, DATE, "")
    assert len(db.tables["notifications"]) == 1


def test_判定が変わらないとき通知は作られない():
    """受け入れ条件: 判定が変わらないとき、通知は作られない。"""
    db = make_db(metrics=[level("2026-12-09", REALISTIC), level(DATE, REALISTIC)])
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []
    db = make_db(metrics=[level("2026-12-09", "none"), level(DATE, "none")])
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []


def test_鍵が空なら保存だけして送信せず終了コード0(capsys):
    """受け入れ条件: FIREBASE_SERVICE_ACCOUNT が空のとき、保存され、送信されず、終了コード 0。"""
    db = make_db(large=[holding("2026-12-08T10:00:00+09:00")])
    assert catalyst.run(db, DATE, "") == 0
    assert len(db.tables["notifications"]) == 1
    assert db.tables["notifications"][0].get("sent_at") is None
    assert "送信を飛ばしました" in capsys.readouterr().out


def rule(type_, enabled=True, priority="high"):
    return {"user_id": "u1", "type": type_, "enabled": enabled, "priority": priority, "params": {}}


def test_activistの設定がオフなら大量保有報告があっても通知は作られない():
    """受け入れ条件: catalyst_activist が enabled: false のとき、通知は作られない。"""
    db = make_db(large=[holding("2026-12-08T10:00:00+09:00")])
    db.tables["notification_rules"].append(rule("catalyst_activist", enabled=False))
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []


def test_activistの設定の優先度が通知のpriorityになる():
    """受け入れ条件: catalyst_activist の priority が mid のとき、通知の priority が mid になる。"""
    db = make_db(large=[holding("2026-12-08T10:00:00+09:00")])
    db.tables["notification_rules"].append(rule("catalyst_activist", priority="mid"))
    catalyst.run(db, DATE, "")
    assert [n["priority"] for n in db.tables["notifications"]] == ["mid"]


def test_清原流の設定がオフなら通知は作られず_オンなら優先度が反映される():
    """catalyst_kiyohara_realistic も同じく、オフなら作らず、priority を使う。"""
    db = make_db(metrics=[level(DATE, REALISTIC)])
    db.tables["notification_rules"].append(rule("catalyst_kiyohara_realistic", enabled=False))
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []
    db = make_db(metrics=[level(DATE, REALISTIC)])
    db.tables["notification_rules"].append(rule("catalyst_kiyohara_realistic", priority="low"))
    catalyst.run(db, DATE, "")
    assert [n["priority"] for n in db.tables["notifications"]] == ["low"]


def test_片方の種類の設定はもう片方に影響しない():
    """activist をオフにしても、清原流の通知は作られる。"""
    db = make_db(large=[holding("2026-12-08T10:00:00+09:00")], metrics=[level(DATE, REALISTIC)])
    db.tables["notification_rules"].append(rule("catalyst_activist", enabled=False))
    catalyst.run(db, DATE, "")
    assert [n["type"] for n in db.tables["notifications"]] == ["catalyst_kiyohara_realistic"]


def test_ほかのテーブルに書き込まない():
    """受け入れ条件: metrics_daily、candidates、notification_rules に書き込まない。"""
    db = make_db(large=[holding("2026-12-08T10:00:00+09:00")], metrics=[level(DATE, REALISTIC)])
    before = copy.deepcopy(db.tables)
    catalyst.run(db, DATE, "")
    for name in before:
        if name != "notifications":
            assert db.tables[name] == before[name]


def test_日付を省くとmetrics_edinet_dailyの最新の日になる():
    """--date を省くと metrics_edinet_daily の最新の日。"""
    db = make_db(metrics=[level("2026-12-09", None), level(DATE, REALISTIC)])
    assert catalyst.latest_metric_date(db) == DATE
    assert catalyst.latest_metric_date(make_db()) is None


def tob_doc(submitted_at, doc_type="240", code="13010", doc_id="S100T"):
    return {
        "doc_id": doc_id,
        "code": code,
        "doc_type_code": doc_type,
        "filer_name": "ABC ホールディングス",
        "submitted_at": submitted_at,
    }


def test_公開買付届出書で高優先度のTOB通知が1件作られる():
    """受け入れ条件: 監視中の銘柄に 240 が 4 日前以内に出ると catalyst_tob / high の通知が 1 件。"""
    db = make_db(docs=[tob_doc("2026-12-08T10:00:00+09:00")])
    catalyst.run(db, DATE, "")
    (n,) = db.tables["notifications"]
    assert (n["type"], n["priority"], n["code"]) == ("catalyst_tob", "high", "13010")
    assert n["title"] == "極洋: ABC ホールディングスが公開買付届出書を提出"
    assert n["dedupe_key"] == "catalyst_tob:S100T"


def test_意見表明報告書の通知():
    """受け入れ条件: 290 のタイトルは「意見表明報告書を提出」。"""
    db = make_db(docs=[tob_doc("2026-12-08T10:00:00+09:00", doc_type="290")])
    catalyst.run(db, DATE, "")
    assert [n["title"] for n in db.tables["notifications"]] == ["極洋: 意見表明報告書を提出"]


def test_TOBは4日前より前の提出なら通知されない():
    """受け入れ条件: 対象日の 4 日前より前（前日 23:59 日本時間）は通知なし。境界の 0:00 は対象。"""
    db = make_db(docs=[tob_doc("2026-12-05T23:59:00+09:00")])
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []
    db = make_db(docs=[tob_doc("2026-12-06T00:00:00+09:00")])
    catalyst.run(db, DATE, "")
    assert len(db.tables["notifications"]) == 1


def test_TOBは監視していない銘柄と対象外の書類種別では通知されない():
    """受け入れ条件: 計画に無い銘柄、240・290 以外の書類では通知なし。"""
    db = make_db(
        docs=[
            tob_doc("2026-12-08T10:00:00+09:00", code="99990", doc_id="S1"),
            tob_doc("2026-12-08T10:00:00+09:00", doc_type="120", doc_id="S2"),
        ]
    )
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []


def test_TOBを同じ書類で2回実行しても通知は1件のまま():
    """受け入れ条件: dedupe_key は catalyst_tob:<doc_id>。"""
    db = make_db(docs=[tob_doc("2026-12-08T10:00:00+09:00")])
    catalyst.run(db, DATE, "")
    catalyst.run(db, DATE, "")
    assert len(db.tables["notifications"]) == 1


def test_TOBの設定がオフなら通知は作られない():
    """受け入れ条件: catalyst_tob が enabled: false のとき、通知は作られない。"""
    db = make_db(docs=[tob_doc("2026-12-08T10:00:00+09:00")])
    db.tables["notification_rules"].append(rule("catalyst_tob", enabled=False))
    catalyst.run(db, DATE, "")
    assert db.tables["notifications"] == []
