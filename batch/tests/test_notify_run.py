"""notify.run のテスト（Supabase は偽のクライアント）。"""

from types import SimpleNamespace

from jpsc.notify import run

DATE = "2026-08-10"  # 月曜（振り返りの通知は出ない）


class Result:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.filters, self.desc, self.key, self.lim = [], False, None, None
        self.rows = None

    def select(self, cols):
        return self

    def _filter(op):
        def add(self, k, v):
            self.filters.append((k, op, v))
            return self

        return add

    eq, lt, lte, in_ = _filter("eq"), _filter("lt"), _filter("lte"), _filter("in")

    def order(self, k, desc=False):
        self.key, self.desc = k, desc
        return self

    def limit(self, n):
        self.lim = n
        return self

    def upsert(self, rows, on_conflict=None, ignore_duplicates=False):
        assert on_conflict == "user_id,dedupe_key" and ignore_duplicates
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


def make_db():
    """損切りライン 984 円、終値 1000 円（距離 1.6%）の保有 1 件。"""
    return FakeSupabase(
        {
            "stocks": [{"code": "1234", "name": "テスト工業"}],
            "plans": [
                {
                    "user_id": "u1",
                    "code": "1234",
                    "status": "holding",
                    "entry_price": 1230.0,
                    "stop_loss_pct": 20,
                    "target_price": None,
                }
            ],
            "adjusted_prices": [
                {"code": "1234", "trade_date": DATE, "close": 1000.0, "volume": 100}
            ],
            "metrics_daily": [],
            "candidates": [],
            "notification_rules": [],
            "notifications": [],
        }
    )


def test_保有1件が損切り接近なら通知が1件保存される(capsys):
    """保有 1 件が損切り接近のとき、通知が 1 件保存される。"""
    db = make_db()
    assert run.run(db, DATE) == 0
    saved = db.tables["notifications"]
    assert len(saved) == 1
    n = saved[0]
    assert (n["user_id"], n["type"], n["code"], n["notify_date"]) == (
        "u1",
        "stop_loss",
        "1234",
        DATE,
    )
    assert n["dedupe_key"] == f"stop_loss:1234:{DATE}"
    assert {"priority", "title", "body", "detail"} <= n.keys()
    out = capsys.readouterr().out
    assert "通知を 1 件作りました" in out
    assert "テスト工業" not in out


def test_同じ日に2回実行しても件数が増えない(capsys):
    """同じ日に 2 回実行しても、通知の件数が増えない。"""
    db = make_db()
    run.run(db, DATE)
    run.run(db, DATE)
    assert len(db.tables["notifications"]) == 1
    assert "通知を 0 件作りました" in capsys.readouterr().out


def test_終値が無い銘柄とclosedの計画は読まない():
    """終値が無い銘柄は外し、status が holding か planned の行だけを読む。"""
    db = make_db()
    db.tables["plans"][0]["status"] = "closed"
    assert run.load_plans(db, "u1", DATE) == []
    db = make_db()
    db.tables["adjusted_prices"] = []
    assert run.load_plans(db, "u1", DATE) == []


def test_出来高は直近21営業日を古い順に渡す():
    """その日を含む直近 21 営業日分の出来高を古い順に返す。"""
    db = make_db()
    db.tables["adjusted_prices"] = [
        {"code": "1234", "trade_date": f"2026-07-{d:02d}", "close": 1, "volume": d}
        for d in range(1, 31)
    ] + [{"code": "1234", "trade_date": DATE, "close": 1, "volume": 99}]
    vols = run.load_volumes(db, ["1234"], DATE)["1234"]
    assert len(vols) == 21
    assert vols[0] == 11 and vols[-1] == 99


def test_清原流はその日と直前の判定を渡す():
    """その日と、その日より前でいちばん新しい kiyohara_level を渡す。"""
    db = make_db()
    db.tables["metrics_daily"] = [
        {"code": "1234", "metric_date": "2026-08-01", "kiyohara_level": "x"},
        {"code": "1234", "metric_date": "2026-08-07", "kiyohara_level": "none"},
        {"code": "1234", "metric_date": DATE, "kiyohara_level": "ultimate_1x"},
    ]
    assert run.load_kiyohara_levels(db, ["1234"], DATE) == {"1234": ["none", "ultimate_1x"]}


def _cand(run_date, code, strategy):
    return {"user_id": "u1", "run_date": run_date, "code": code, "strategy": strategy}


def test_候補は前回の実行日と比べ前が無ければnull():
    """候補は戦略ごとの銘柄コード。前の実行が無ければ previous は None。"""
    db = make_db()
    db.tables["candidates"] = [_cand(DATE, "1111", "kiyohara")]
    assert run.load_candidates(db, "u1", DATE) == {
        "today": {"kiyohara": ["1111"], "endo": []},
        "previous": None,
    }
    db.tables["candidates"] += [
        _cand("2026-08-07", "2222", "endo"),
        _cand("2026-08-01", "3333", "endo"),
    ]
    got = run.load_candidates(db, "u1", DATE)
    assert got["previous"] == {"kiyohara": [], "endo": ["2222"]}


def test_設定の行は初期値に上書きされる():
    """notification_rules の行は種類ごとの設定になり、行が無い種類は初期値を使う。"""
    db = make_db()
    db.tables["notification_rules"] = [
        {
            "user_id": "u1",
            "type": "stop_loss",
            "enabled": False,
            "priority": "low",
            "params": {"near_stop_pct": 0.1},
        }
    ]
    assert run.load_rules(db, "u1") == {
        "stop_loss": {"enabled": False, "priority": "low", "near_stop_pct": 0.1}
    }
    run.run(db, DATE)
    assert db.tables["notifications"] == []


def _reviews(date, previous, rules=None):
    db = make_db()
    db.tables["plans"] = []
    db.tables["candidates"] = [_cand(previous, "1111", "endo"), _cand(date, "1111", "endo")]
    db.tables["notification_rules"] = rules or []
    run.run(db, date)
    run.run(db, date)
    return [(n["dedupe_key"], n["notify_date"], n["body"]) for n in db.tables["notifications"]]


def test_振り返りの通知に_Claude_に頼む手順を書く():
    got = _reviews("2026-08-07", "2026-08-06")
    assert got == [("review_due:2026-08-07", "2026-08-07", run.REVIEW_BODY)]


def test_振り返りの日が休みなら_次の実行日に1件だけ出す():
    """12/31（月末）と 1/1（金曜）が休みなら、1/4 に 1 件だけ出す。休みをはさまなければ出さない。"""
    got = _reviews("2027-01-04", "2026-12-30")
    assert got == [("review_due:2027-01-01", "2027-01-04", run.REVIEW_BODY)]
    assert _reviews("2026-08-10", "2026-08-07") == []


def test_振り返りをオフにしていれば_休みの後も出さない():
    off = {"user_id": "u1", "type": "review_due", "enabled": False, "priority": "low"}
    assert _reviews("2027-01-04", "2026-12-30", [off]) == []


def _proposals(date, run_dates, params=None):
    db = make_db()
    db.tables["plans"] = []
    db.tables["candidates"] = [_cand(d, "1111", "endo") for d in [*run_dates, date]]
    if params is not None:
        rule = {"user_id": "u1", "type": "review_due", "enabled": True, "priority": "low"}
        db.tables["notification_rules"] = [{**rule, "params": params}]
    run.run(db, date)
    run.run(db, date)
    rows = [n for n in db.tables["notifications"] if n["type"] == "proposal_due"]
    return [(n["dedupe_key"], "12 月の集計" in n["body"]) for n in rows]


def test_月の最初の実行日に_2か月前の改善提案を1件頼む():
    runs = ["2026-12-30", "2027-01-29"]
    assert _proposals("2027-02-01", runs) == [("proposal_due:2026-12", True)]
    assert _proposals("2027-02-02", [*runs, "2027-02-01"]) == []
    assert _proposals("2027-02-01", runs, {"proposal": False}) == []


def test_2か月前の候補が無ければ_改善提案は頼まない():
    """2027-01-04 は 11 月の候補が無いので出さない。"""
    assert _proposals("2027-01-04", ["2026-09-18", "2026-12-30"]) == []
