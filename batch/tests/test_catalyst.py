"""catalyst（アクティビストの参入と清原流の判定変化の通知）のテスト。Supabase は偽のクライアント。"""

import copy
from types import SimpleNamespace

import pytest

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

    def range(self, a, b):
        assert a == 0  # 少ない行だけを扱う
        return self.limit(b + 1)

    def upsert(self, rows, on_conflict=None, ignore_duplicates=False):
        self.rows, self.conflict, self.ignore = rows, on_conflict, ignore_duplicates
        return self

    def execute(self):
        table = self.db.tables.setdefault(self.name, [])
        if self.rows is not None:
            keys = (self.conflict or "user_id,dedupe_key").split(",")
            new = []
            for r in self.rows:
                same = [t for t in table if all(t.get(k) == r.get(k) for k in keys)]
                if same:
                    if not self.ignore:
                        same[0].update(r)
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
            "adjusted_prices": [{"code": "13010", "trade_date": DATE, "close": 1200.0}],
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
    # catalyst_activist は作られない（アクティビスト以外は disclosure_large_holding で通知する）
    assert [n for n in db.tables["notifications"] if n["type"] == "catalyst_activist"] == []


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


DIV_DATE = "2026-12-18"


def fs(disclosed, period, forecast=None, nx=None, code="12340"):
    raw = {"NxFDivAnn": nx} if nx is not None else {}
    return {
        "code": code,
        "disclosed_date": disclosed,
        "period_type": period,
        "forecast_dividend_annual": forecast,
        "raw": raw,
    }


def div_db(rows, rules=None):
    db = make_db()
    db.tables["plans"] = [{"user_id": "u1", "code": "12340", "status": "planned"}]
    db.tables["stocks"] = [{"code": "12340", "name": "テスト"}]
    db.tables["adjusted_prices"] = [{"code": "12340", "trade_date": DIV_DATE, "close": 1000.0}]
    db.tables["financial_statements"] = rows
    db.tables["notification_rules"] = rules or []
    return db


def div_items(db, date=DIV_DATE):
    plans = [{"code": "12340", "name": "テスト"}]
    return catalyst.dividend_notifications(db, plans, date)


def test_2Qの増配予想で高優先度の通知が1件作られる():
    """受け入れ条件: 2Q の予想配当 60 が前回（1Q の 50）より増えると catalyst_dividend / high の通知が 1 件。"""
    db = div_db([fs("2026-11-10", "1Q", 50), fs("2026-12-16", "2Q", 60)])
    (n,) = div_items(db)
    assert (n["type"], n["priority"], n["code"]) == ("catalyst_dividend", "high", "12340")
    assert n["title"] == "テスト: 増配予想（年 50 円 → 60 円）"
    assert n["dedupe_key"] == "catalyst_dividend:12340:2026-12-16"


def test_FYの行はrawのNxFDivAnnを予想配当として使う():
    """受け入れ条件: FY の行では raw.NxFDivAnn（来期予想）を使う。"""
    db = div_db([fs("2026-11-10", "3Q", 60), fs("2026-12-16", "FY", forecast=None, nx="70")])
    (n,) = div_items(db)
    assert n["title"] == "テスト: 増配予想（年 60 円 → 70 円）"


@pytest.mark.parametrize(
    ("factor", "now", "title"),
    [(10, 500, None), (0.5, 30, "テスト: 増配予想（年 25 円 → 30 円）")],
)
def test_開示の間に分割や併合があれば基準をそろえて比べる(factor, now, title):
    """50 円の後、10 株を 1 株に併合して 500 円なら増配ではない。1:2 の分割で 30 円なら増配。"""
    db = div_db([fs("2026-11-10", "1Q", 50), fs("2026-12-16", "2Q", now)])
    db.tables["stock_splits"] = [{"code": "12340", "ex_date": "2026-12-01", "factor": factor}]
    assert [n["title"] for n in div_items(db)] == ([title] if title else [])


def test_FYの行ではforecast_dividend_annualを見ない():
    """FY の当期の予想配当（FDivAnn）は使わず、NxFDivAnn が空なら予想なし。"""
    db = div_db([fs("2026-11-10", "3Q", 60), fs("2026-12-16", "FY", forecast=99, nx="")])
    assert div_items(db) == []


def test_同じか減配_予想なし_前の開示なしでは通知されない():
    """受け入れ条件: 同額・減額、どちらかが予想なし、前の開示が無いときは通知なし。"""
    assert div_items(div_db([fs("2026-11-10", "1Q", 60), fs("2026-12-16", "2Q", 60)])) == []
    assert div_items(div_db([fs("2026-11-10", "1Q", 60), fs("2026-12-16", "2Q", 50)])) == []
    assert div_items(div_db([fs("2026-11-10", "1Q", None), fs("2026-12-16", "2Q", 60)])) == []
    assert div_items(div_db([fs("2026-11-10", "1Q", 50), fs("2026-12-16", "2Q", None)])) == []
    assert div_items(div_db([fs("2026-12-16", "2Q", 60)])) == []


def test_開示日が4日前より前なら通知されない():
    """受け入れ条件: 2026-12-14 より前の開示では通知しない（12-14 ちょうどは対象）。"""
    old = [fs("2026-11-10", "1Q", 50)]
    assert div_items(div_db(old + [fs("2026-12-13", "2Q", 60)])) == []
    assert len(div_items(div_db(old + [fs("2026-12-14", "2Q", 60)]))) == 1


def test_増配が監視していない銘柄では通知されない():
    """受け入れ条件: plans に無い銘柄は対象外。"""
    rows = [fs("2026-11-10", "1Q", 50, code="99990"), fs("2026-12-16", "2Q", 60, code="99990")]
    assert div_items(div_db(rows)) == []


def test_増配を2回動かしても通知は1件のまま():
    """受け入れ条件: dedupe_key は catalyst_dividend:<code>:<開示日>。"""
    db = div_db([fs("2026-11-10", "1Q", 50), fs("2026-12-16", "2Q", 60)])
    catalyst.run(db, DIV_DATE, "")
    catalyst.run(db, DIV_DATE, "")
    ns = [n for n in db.tables["notifications"] if n["type"] == "catalyst_dividend"]
    assert [n["dedupe_key"] for n in ns] == ["catalyst_dividend:12340:2026-12-16"]


def test_増配の設定がオフなら通知は作られない():
    """受け入れ条件: catalyst_dividend が enabled: false のとき、通知は作られない。"""
    db = div_db(
        [fs("2026-11-10", "1Q", 50), fs("2026-12-16", "2Q", 60)],
        rules=[rule("catalyst_dividend", enabled=False)],
    )
    catalyst.run(db, DIV_DATE, "")
    assert [n for n in db.tables["notifications"] if n["type"] == "catalyst_dividend"] == []


# --- 決算後の仮説の検証（#226） ---


def hyp(status="open", created_at="2026-12-01T00:30:00+09:00"):
    return {
        "id": "h1",
        "user_id": "u1",
        "code": "13010",
        "status": status,
        "created_at": created_at,
    }


def stmt(disclosed, op, code="13010"):
    return {"code": code, "disclosed_date": disclosed, "forecast_op_income": op}


def check_db(statements, hypotheses=None, rules=None):
    db = make_db()
    db.tables["hypotheses"] = [hyp()] if hypotheses is None else hypotheses
    db.tables["financial_statements"] = statements
    db.tables["hypothesis_checks"] = []
    db.tables["metrics_daily"] = [
        {"code": "13010", "metric_date": "2026-12-08", "op_growth": 0.5, "growth_rate": 0.9},
        {"code": "13010", "metric_date": "2026-12-09", "op_growth": -0.1, "growth_rate": 0.2},
        {"code": "13010", "metric_date": "2026-12-10", "op_growth": -0.2, "growth_rate": 0.3},
    ]
    db.tables["adjusted_prices"] = [
        {"code": "13010", "trade_date": "2026-11-30", "close": 1000.0},
        {"code": "13010", "trade_date": "2026-12-09", "close": 1100.0},
        {"code": "13010", "trade_date": DATE, "close": 1200.0},
    ]
    db.tables["notification_rules"] = rules or []
    return db


def checks_of(db):
    return db.tables["hypothesis_checks"]


def hc_notifications(db):
    return [n for n in db.tables["notifications"] if n["type"] == "hypothesis_check"]


def test_決算の開示で検証の行が1行作られ値が入る():
    """受け入れ条件: 開示日ごとに 1 行。値と判定が入る。"""
    db = check_db([stmt("2026-12-09", 8e8), stmt("2026-11-10", 10e8)])
    catalyst.run(db, DATE, "")
    (row,) = checks_of(db)
    assert row["disclosed_date"] == "2026-12-09"
    assert row["op_growth"] == -0.1  # 開示日以後でいちばん古い metrics_daily
    assert row["sales_growth"] == 0.2
    assert row["forecast_op_now"] == 8e8
    assert row["forecast_op_before"] == 10e8
    assert row["price_start"] == 1000.0  # 仮説を作った日（12/01）以前でいちばん新しい終値
    assert row["price_now"] == 1200.0
    assert row["verdict"] == "warning"
    assert len(row["reasons"]) == 2


def test_値が無ければnullで順調になる():
    """受け入れ条件: metrics_daily や前の開示が無ければ null。"""
    db = check_db([stmt("2026-12-09", 8e8)])
    db.tables["metrics_daily"] = []
    catalyst.run(db, DATE, "")
    (row,) = checks_of(db)
    assert row["op_growth"] is None
    assert row["sales_growth"] is None
    assert row["forecast_op_before"] is None
    assert row["verdict"] == "on_track"


def test_同じ開示日の複数行は先に並んだ1行を使う():
    db = check_db([stmt("2026-12-09", 8e8), stmt("2026-12-09", 1e8)])
    catalyst.run(db, DATE, "")
    (row,) = checks_of(db)
    assert row["forecast_op_now"] == 8e8


def test_2回動かしても行も通知も増えない():
    """受け入れ条件: 2 回動かしても hypothesis_checks の行も通知も増えない。"""
    db = check_db([stmt("2026-12-09", 8e8), stmt("2026-11-10", 10e8)])
    catalyst.run(db, DATE, "")
    catalyst.run(db, DATE, "")
    assert len(checks_of(db)) == 1
    assert len(hc_notifications(db)) == 1
    assert hc_notifications(db)[0]["dedupe_key"] == "hypothesis_check:h1:2026-12-09"


def test_openでない仮説では行も通知も作られない():
    """受け入れ条件: 状態が open 以外の仮説。"""
    db = check_db([stmt("2026-12-09", 8e8)], hypotheses=[hyp(status="kept")])
    catalyst.run(db, DATE, "")
    assert checks_of(db) == []
    assert hc_notifications(db) == []


def test_仮説を作る前の開示では行も通知も作られない():
    """受け入れ条件: 仮説を作った日（日本時間）以前の開示。UTC では 12/08 でも日本時間は 12/09。"""
    db = check_db(
        [stmt("2026-12-09", 8e8)], hypotheses=[hyp(created_at="2026-12-08T16:00:00+00:00")]
    )
    catalyst.run(db, DATE, "")
    assert checks_of(db) == []
    assert hc_notifications(db) == []


def test_4日前より前の開示は対象外():
    db = check_db([stmt("2026-12-05", 8e8)])
    catalyst.run(db, DATE, "")
    assert checks_of(db) == []


def test_通知設定がオフでも記録は保存され通知だけ作られない():
    """受け入れ条件: hypothesis_check がオフでも行は保存される。"""
    db = check_db([stmt("2026-12-09", 8e8)], rules=[rule("hypothesis_check", enabled=False)])
    catalyst.run(db, DATE, "")
    assert len(checks_of(db)) == 1
    assert hc_notifications(db) == []


def test_検証の通知は銘柄名つきで1件作られる():
    db = check_db([stmt("2026-12-09", 8e8), stmt("2026-11-10", 10e8)])
    catalyst.run(db, DATE, "")
    (n,) = hc_notifications(db)
    assert n["title"].startswith("極洋: 決算後の仮説の検証（要注意")
