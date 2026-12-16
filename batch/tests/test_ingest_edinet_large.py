import pytest

from jpsc.edinet_large import PURPOSE, RATIO, RATIO_PREV
from jpsc.ingest import edinet_large as ing


def csv_row(element_id, value, context_id="FilingDateInstant"):
    return {"element_id": element_id, "context_id": context_id, "value": value}


def holding_rows(ratio="0.0712", prev="0.0560"):
    return [
        csv_row(RATIO, ratio),
        csv_row(RATIO_PREV, prev),
        csv_row(PURPOSE, "純投資"),
    ]


class Query:
    def __init__(self, db, table):
        self.db, self.name = db, table
        self.op = "select"
        self.filters = {}
        self.rows = []

    def select(self, cols):
        return self

    def in_(self, col, values):
        self.filters[col] = ("in", values)
        return self

    def eq(self, col, value):
        self.filters[col] = ("eq", value)
        return self

    def order(self, col):
        return self

    def range(self, start, end):
        self.rng = (start, end)
        return self

    def insert(self, row):
        self.op = "insert"
        self.rows = [row]
        return self

    def _match(self, row):
        for col, (kind, v) in self.filters.items():
            if kind == "in" and row.get(col) not in v:
                return False
            if kind == "eq" and row.get(col) != v:
                return False
        return True

    def execute(self):
        table = self.db.tables[self.name]
        if self.op == "insert":
            table.extend(self.rows)
            return None
        start, end = self.rng
        data = [r for r in table if self._match(r)]
        return type("R", (), {"data": data[start : end + 1]})()


class FakeSupabase:
    def __init__(self, docs, large=(), codes=None, stocks=("13010", "1001", "1002", "1003")):
        if codes is None:
            codes = {"E00012": "13010", "E1": "1001", "E2": "1002", "E3": "1003"}
        self.tables = {
            "edinet_documents": list(docs),
            "large_holdings": list(large),
            "edinet_codes": [{"edinet_code": k, "code": v} for k, v in codes.items()],
            "stocks": [{"code": c} for c in stocks],
            "activists": [
                {"id": 7, "name": "ストラテジックキャピタル", "aliases": []},
                {"id": 8, "name": "シティインデックスイレブンス", "aliases": ["南青山不動産"]},
            ],
        }

    def table(self, name):
        return Query(self, name)


class FakeClient:
    def download_csv(self, doc_id):
        return doc_id.encode()


def ldoc(doc_id, issuer="E00012", filer="株式会社ストラテジックキャピタル", doc_type="350"):
    return {
        "doc_id": doc_id,
        "issuer_edinet_code": issuer,
        "doc_type_code": doc_type,
        "filer_name": filer,
        "submitted_at": "2026-12-01T00:00:00+09:00",
        "csv_flag": True,
    }


@pytest.fixture
def csv_by_doc(monkeypatch):
    data = {}

    def fake_read(raw):
        value = data.get(raw.decode(), holding_rows())
        if isinstance(value, Exception):
            raise value
        return value

    monkeypatch.setattr(ing, "read_csv_zip", fake_read)
    return data


def test_code_is_resolved_from_edinet_codes(csv_by_doc):
    """issuer_edinet_code が E00012 で E00012 → 13010 があり stocks に 13010 があるとき、code が 13010 で保存される"""
    db = FakeSupabase([ldoc("A")])
    assert ing.ingest(FakeClient(), db, 200) == []
    [row] = db.tables["large_holdings"]
    assert row["code"] == "13010"
    assert row["is_activist"] is True
    assert row["activist_id"] == 7
    assert row["ratio"] == 0.0712
    assert row["ratio_prev"] == 0.056


def test_unknown_issuer_is_not_saved_and_processing_continues(csv_by_doc, capsys):
    """issuer_edinet_code が edinet_codes に無いとき、保存されず、処理は続く"""
    db = FakeSupabase([ldoc("A", issuer="E99999"), ldoc("B")])
    assert ing.ingest(FakeClient(), db, 200) == []
    assert [r["doc_id"] for r in db.tables["large_holdings"]] == ["B"]
    assert "1 件" in capsys.readouterr().out


def test_issuer_not_in_stocks_is_not_saved(csv_by_doc):
    """edinet_codes で引けても stocks に無い銘柄は保存されない"""
    db = FakeSupabase([ldoc("A")], stocks=())
    assert ing.ingest(FakeClient(), db, 200) == []
    assert db.tables["large_holdings"] == []


def test_processed_documents_are_skipped(csv_by_doc):
    """すでに large_holdings に doc_id がある書類は、もう一度処理されない"""
    done = {"doc_id": "A", "code": "13010"}
    db = FakeSupabase([ldoc("A"), ldoc("B")], [done])
    csv_by_doc["A"] = RuntimeError("読まれてはいけない")
    assert ing.ingest(FakeClient(), db, 200) == []
    assert [r["doc_id"] for r in db.tables["large_holdings"]] == ["A", "B"]


def test_only_target_doc_types_within_limit(csv_by_doc):
    """対象は 350・360 で csv_flag が true のものだけ。--limit の件数まで処理する"""
    off = {**ldoc("D"), "csv_flag": False}
    docs = [ldoc("A"), ldoc("B", doc_type="120"), off, ldoc("E", doc_type="360"), ldoc("F")]
    db = FakeSupabase(docs)
    pending, _ = ing.pending_documents(db, 2)
    assert [d["doc_id"] for d in pending] == ["A", "E"]


def test_failure_does_not_stop_others(csv_by_doc, capsys, monkeypatch):
    """2 件目で例外が起きたとき、1 件目と 3 件目は保存され、終了コードが 1 になる"""
    docs = [ldoc("D1", "E1"), ldoc("D2", "E2"), ldoc("D3", "E3")]
    db = FakeSupabase(docs)
    csv_by_doc["D2"] = RuntimeError("boom")
    monkeypatch.setattr(ing.Config, "from_env", classmethod(lambda cls: _Cfg()))
    monkeypatch.setattr(ing.EdinetConfig, "from_env", classmethod(lambda cls: None))
    monkeypatch.setattr(ing, "EdinetClient", lambda cfg: FakeClient())
    import supabase

    monkeypatch.setattr(supabase, "create_client", lambda *a: db)
    with pytest.raises(SystemExit) as e:
        ing.main(["--limit", "10"])
    assert e.value.code == 1
    assert {r["doc_id"] for r in db.tables["large_holdings"]} == {"D1", "D3"}
    assert "D2" in capsys.readouterr().out


class _Cfg:
    supabase_url = "u"
    supabase_service_role_key = "k"
