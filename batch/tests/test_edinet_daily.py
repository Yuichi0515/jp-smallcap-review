import pytest

from jpsc import edinet_daily as ed

DAY = "2026-12-10"


class Query:
    def __init__(self, db, table):
        self.db, self.name = db, table
        self.op = "select"
        self.filters = []
        self.orders = []
        self.rng = None
        self.lim = None
        self.row = None

    def select(self, cols):
        return self

    def eq(self, col, value):
        self.filters.append((col, "eq", value))
        return self

    def lte(self, col, value):
        self.filters.append((col, "lte", value))
        return self

    def in_(self, col, values):
        self.filters.append((col, "in", values))
        return self

    def order(self, col, desc=False):
        self.orders.append((col, desc))
        return self

    def range(self, start, end):
        self.rng = (start, end)
        return self

    def limit(self, n):
        self.lim = n
        return self

    def upsert(self, row, on_conflict=None):
        self.op, self.row, self.conflict = "upsert", row, on_conflict
        return self

    def _match(self, r):
        for col, kind, v in self.filters:
            x = r.get(col)
            if kind == "eq" and x != v:
                return False
            if kind == "lte" and not (x is not None and str(x) <= v):
                return False
            if kind == "in" and x not in v:
                return False
        return True

    def execute(self):
        self.db.calls.append((self.name, self.op))
        if self.op == "upsert":
            batch = self.row if isinstance(self.row, list) else [self.row]
            self.db.upsert_sizes.append(len(batch))
            bad = self.db.fail_codes.get(self.name, set())
            if any(r["code"] in bad for r in batch):
                raise RuntimeError("boom")
            keys = self.conflict.split(",")
            table = self.db.tables.setdefault(self.name, [])
            for row in batch:
                table[:] = [r for r in table if [r[k] for k in keys] != [row[k] for k in keys]]
                table.append(row)
            return type("R", (), {"data": batch})()
        rows = [r for r in self.db.tables.get(self.name, []) if self._match(r)]
        for col, desc in reversed(self.orders):
            rows.sort(key=lambda r: str(r.get(col)), reverse=desc)
        if self.rng:
            rows = rows[self.rng[0] : self.rng[1] + 1]
        if self.lim is not None:
            rows = rows[: self.lim]
        return type("R", (), {"data": rows})()


class FakeDb:
    def __init__(self, **tables):
        self.tables = {k: list(v) for k, v in tables.items()}
        self.calls = []
        self.fail_codes = {}
        self.upsert_sizes = []

    def table(self, name):
        return Query(self, name)


def make_db(codes=("1111", "2222", "3333"), **extra):
    tables = {
        "metrics_daily": [{"code": c, "metric_date": DAY} for c in codes],
        "daily_prices": [{"code": c, "trade_date": DAY, "close": 100.0} for c in codes],
        "financial_statements": [
            {
                "code": c,
                "disclosed_date": "2026-11-01",
                "period_type": "FY",
                "cash_eq": 1000.0,
                "total_assets": 5000.0,
                "equity": 4000.0,
                "period_end": "2026-09-30",
                "shares_outstanding": 10.0,
                "forecast_net_profit": 100.0,
                "net_profit": 100.0,
            }
            for c in codes
        ],
    }
    tables.update(extra)
    return FakeDb(**tables)


def balance(code, doc_id="B1", period_end="2026-03-31", submitted="2026-06-25T09:00:00+09:00"):
    return {
        "code": code,
        "period_end": period_end,
        "doc_id": doc_id,
        "interest_bearing_debt": 200.0,
        "inventories": 10.0,
        "total_assets": 100.0,
        "submitted_at": submitted,
    }


def saved(db):
    return {r["code"]: r for r in db.tables.get("metrics_edinet_daily", [])}


def test_3銘柄あれば3行がupsertされる():
    """その日の metrics_daily に 3 銘柄があるとき、3 行が metrics_edinet_daily に upsert される"""
    db = make_db()
    assert ed.run(db, DAY) == []
    assert sorted(saved(db)) == ["1111", "2222", "3333"]
    assert all(r["metric_date"] == DAY for r in saved(db).values())


def test_提出が後のbalanceは使わない():
    """balance_details に、その日より後に提出された行しか無い銘柄のとき、nc_realistic が null"""
    db = make_db(
        codes=("1111",),
        balance_details=[balance("1111", submitted="2026-12-11T09:00:00+09:00")],
    )
    ed.run(db, DAY)
    row = saved(db)["1111"]
    assert row["nc_realistic"] is None
    assert row["balance_doc_id"] is None


def test_balance_doc_idが入る():
    """balance_doc_id に、使った balance_details の doc_id が入る"""
    db = make_db(codes=("1111",), balance_details=[balance("1111", doc_id="B9")])
    ed.run(db, DAY)
    row = saved(db)["1111"]
    assert row["balance_doc_id"] == "B9"
    assert row["nc_realistic"] == 800.0


def holder(doc_id, as_of, ratio):
    return {
        "id": hash((doc_id, ratio)) % 10000,
        "code": "1111",
        "as_of": as_of,
        "doc_id": doc_id,
        "holder_name": f"{doc_id}-{ratio}",
        "ratio": ratio,
        "is_officer": True,
    }


def test_as_ofが最新の書類でオーナー比率を計算する():
    """as_of が 2025-03-31 と 2026-03-31 の書類があるとき、2026-03-31 の書類で計算する"""
    db = make_db(
        codes=("1111",),
        shareholders=[holder("OLD", "2025-03-31", 0.5), holder("NEW", "2026-03-31", 0.2)],
        edinet_documents=[
            {"doc_id": "OLD", "submitted_at": "2025-06-25T09:00:00+09:00"},
            {"doc_id": "NEW", "submitted_at": "2026-06-25T09:00:00+09:00"},
        ],
    )
    ed.run(db, DAY)
    row = saved(db)["1111"]
    assert row["owner_ratio"] == pytest.approx(0.2)
    assert row["holders_doc_id"] == "NEW"


def test_提出が後の大株主書類は使わない():
    """その日より後に提出された書類は使わず、その日までの最新の書類を使う"""
    db = make_db(
        codes=("1111",),
        shareholders=[holder("OLD", "2025-03-31", 0.5), holder("NEW", "2026-03-31", 0.2)],
        edinet_documents=[
            {"doc_id": "OLD", "submitted_at": "2025-06-25T09:00:00+09:00"},
            {"doc_id": "NEW", "submitted_at": "2026-12-11T09:00:00+09:00"},
        ],
    )
    ed.run(db, DAY)
    assert saved(db)["1111"]["holders_doc_id"] == "OLD"


def test_2銘柄目が失敗しても残りは保存し1を返す(capsys, monkeypatch):
    """2 銘柄目で例外が起きたとき、1・3 銘柄目は保存され、終了コード 1、2 銘柄目のコードが出る"""
    db = make_db()
    db.fail_codes["metrics_edinet_daily"] = {"2222"}
    monkeypatch.setattr(ed, "Config", type("C", (), {"from_env": staticmethod(lambda: _Cfg())}))
    _install_create_client(monkeypatch, db)
    code = ed.main(["--date", DAY])
    assert code == 1
    assert sorted(saved(db)) == ["1111", "3333"]
    assert "2222" in capsys.readouterr().out


class _Cfg:
    supabase_url = "http://x"
    supabase_service_role_key = "k"


def _install_create_client(monkeypatch, db):
    import sys
    import types

    mod = types.ModuleType("supabase")
    mod.create_client = lambda url, key: db
    monkeypatch.setitem(sys.modules, "supabase", mod)


def test_date省略時はmetrics_dailyの最新の日を使う(monkeypatch):
    """--date を省いたとき、metrics_daily の最新の日が使われる"""
    db = make_db(codes=("1111",))
    db.tables["metrics_daily"].append({"code": "1111", "metric_date": "2026-12-01"})
    monkeypatch.setattr(ed, "Config", type("C", (), {"from_env": staticmethod(lambda: _Cfg())}))
    _install_create_client(monkeypatch, db)
    assert ed.main([]) == 0
    assert [r["metric_date"] for r in db.tables["metrics_edinet_daily"]] == [DAY]


def test_同じ日を2回実行しても重複しない():
    """同じ日を 2 回実行しても、行が重複しない"""
    db = make_db()
    ed.run(db, DAY)
    ed.run(db, DAY)
    assert len(db.tables["metrics_edinet_daily"]) == 3


def test_metrics_dailyには書かない():
    """metrics_daily への upsert・update・insert が呼ばれない"""
    db = make_db()
    ed.run(db, DAY)
    writes = [(t, op) for t, op in db.calls if op != "select"]
    assert writes and all(t == "metrics_edinet_daily" for t, _ in writes)
    assert not any(t == "metrics_daily" and op != "select" for t, op in db.calls)


def test_1000行を超える読み込みはページを分ける():
    """読み込みは 1000 行を超えるとき、ページを分ける"""
    db = make_db(codes=())
    db.tables["metrics_daily"] = [{"code": f"{i:05d}", "metric_date": DAY} for i in range(2500)]
    assert len(ed.target_codes(db, DAY)) == 2500


def test_450銘柄ならdaily_pricesの問い合わせは3回に分かれる():
    """対象が 450 銘柄のとき、daily_prices への問い合わせが 3 回（200、200、50 銘柄）に分かれる"""
    db = make_db(codes=tuple(f"{i:05d}" for i in range(450)))
    ed.run(db, DAY)
    assert db.calls.count(("daily_prices", "select")) == 3


def test_upsertは500行ずつまとめる():
    """450 銘柄なら upsert は 1 回（450 行）、1,200 銘柄なら 3 回（500、500、200 行）"""
    db = make_db(codes=tuple(f"{i:05d}" for i in range(450)))
    ed.run(db, DAY)
    assert db.upsert_sizes == [450]
    db = make_db(codes=tuple(f"{i:05d}" for i in range(1200)))
    ed.run(db, DAY)
    assert db.upsert_sizes == [500, 500, 200]


def test_保存件数を出力する(capsys):
    """最後に「3 銘柄を保存しました（対象日 2026-12-10、」で始まる行が出力される"""
    ed.run(make_db(), DAY)
    assert f"3 銘柄を保存しました（対象日 {DAY}、" in capsys.readouterr().out


def test_計算で例外が起きた銘柄以外は保存する(monkeypatch):
    """1 銘柄の計算で例外が起きたとき、ほかは保存され、その銘柄コードが失敗として返る"""
    real = ed.calc_edinet_metrics

    def boom(close, latest, fy, balance, holders):
        if close == 999.0:
            raise ValueError("x")
        return real(close, latest, fy, balance, holders)

    monkeypatch.setattr(ed, "calc_edinet_metrics", boom)
    db = make_db()
    db.tables["daily_prices"][1]["close"] = 999.0
    assert ed.run(db, DAY) == ["2222"]
    assert sorted(saved(db)) == ["1111", "3333"]


def test_開示の後に分割した銘柄は株数を直して計算する():
    """1:2 の分割なら株数が 2 倍になり、現実的なネットキャッシュ比率は半分になる"""
    split = {"code": "1111", "ex_date": "2026-12-01", "factor": 0.5}
    db = make_db(balance_details=[balance("1111"), balance("2222")], stock_splits=[split])
    rows = {r["code"]: r for r in ed.build_rows(db, ["1111", "2222"], DAY, [])}
    assert rows["2222"]["nc_ratio_realistic"] == pytest.approx(0.8)
    assert rows["1111"]["nc_ratio_realistic"] == pytest.approx(0.4)
