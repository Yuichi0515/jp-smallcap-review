import pytest

from jpsc.edinet_holders import HOLDER_NAME, HOLDER_RATIO, HOLDER_SHARES
from jpsc.ingest import edinet_holders as ing


def csv_row(element_id, context_id, value):
    return {"element_id": element_id, "context_id": context_id, "value": value}


def holder_rows(name, shares="1000", ratio="0.1"):
    ctx = "FilingDateInstant_No1MajorShareholdersMember"
    return [
        csv_row(HOLDER_NAME, ctx, name),
        csv_row(HOLDER_SHARES, ctx, shares),
        csv_row(HOLDER_RATIO, ctx, ratio),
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

    def delete(self):
        self.op = "delete"
        return self

    def insert(self, rows):
        self.op = "insert"
        self.rows = rows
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
        elif self.op == "delete":
            self.db.tables[self.name] = [r for r in table if not self._match(r)]
        else:
            start, end = self.rng
            data = [r for r in table if self._match(r)]
            return type("R", (), {"data": data[start : end + 1]})()
        return None


class FakeSupabase:
    def __init__(self, docs, shareholders=()):
        self.tables = {"edinet_documents": list(docs), "shareholders": list(shareholders)}

    def table(self, name):
        return Query(self, name)


class FakeClient:
    def download_csv(self, doc_id):
        return doc_id.encode()


def edoc(
    doc_id, code="13010", period_end="2026-03-31", doc_type="120", csv_flag=True, submitted_at=""
):
    return {
        "submitted_at": submitted_at,
        "doc_id": doc_id,
        "code": code,
        "period_end": period_end,
        "doc_type_code": doc_type,
        "csv_flag": csv_flag,
    }


@pytest.fixture
def csv_by_doc(monkeypatch):
    """doc_id（download_csv の戻り値）ごとの CSV 行を差し替える。"""
    data = {}

    def fake_read(raw):
        value = data[raw.decode()]
        if isinstance(value, Exception):
            raise value
        return value

    monkeypatch.setattr(ing, "read_csv_zip", fake_read)
    return data


def test_corrected_report_replaces_old_rows(csv_by_doc):
    """同じ (code, as_of) の訂正報告書を処理したとき、古い行が消えて新しい書類の行だけになる"""
    old = {"code": "13010", "as_of": "2026-03-31", "doc_id": "OLD", "holder_name": "旧株主"}
    other = {"code": "13010", "as_of": "2025-03-31", "doc_id": "PREV", "holder_name": "前期"}
    db = FakeSupabase([edoc("NEW", doc_type="130")], [old, other])
    csv_by_doc["NEW"] = holder_rows("新株主")
    assert ing.ingest(FakeClient(), db, 200) == []
    names = {(r["doc_id"], r["holder_name"]) for r in db.tables["shareholders"]}
    assert names == {("PREV", "前期"), ("NEW", "新株主")}


def test_replaced_old_document_is_not_reprocessed(csv_by_doc):
    """訂正で置き換えられた古い書類は、ingest を 2 回続けても新しい書類の行を上書きしない"""
    docs = [
        edoc("OLD", submitted_at="2026-06-20"),
        edoc("NEW", doc_type="130", submitted_at="2026-07-10"),
    ]
    new_row = {"code": "13010", "as_of": "2026-03-31", "doc_id": "NEW", "holder_name": "新株主"}
    db = FakeSupabase(docs, [new_row])
    csv_by_doc["OLD"] = holder_rows("旧株主")
    csv_by_doc["NEW"] = holder_rows("新株主")
    for _ in range(2):
        assert ing.ingest(FakeClient(), db, 200) == []
        assert {(r["doc_id"], r["holder_name"]) for r in db.tables["shareholders"]} == {
            ("NEW", "新株主")
        }


def test_processed_documents_are_skipped(csv_by_doc):
    """すでに shareholders に doc_id がある書類は、もう一度処理されない"""
    done = {"code": "13010", "as_of": "2026-03-31", "doc_id": "A", "holder_name": "既存"}
    db = FakeSupabase([edoc("A"), edoc("B", code="13020")], [done])
    csv_by_doc["B"] = holder_rows("株主B")
    assert ing.ingest(FakeClient(), db, 200) == []
    assert {r["doc_id"] for r in db.tables["shareholders"]} == {"A", "B"}
    assert len(db.tables["shareholders"]) == 2


def test_failure_does_not_stop_others(csv_by_doc, capsys, monkeypatch):
    """2 件目で例外が起きたとき、1 件目と 3 件目は保存され、終了コードが 1 になり、2 件目の doc_id が出力される"""
    docs = [edoc("D1", "1001"), edoc("D2", "1002"), edoc("D3", "1003")]
    db = FakeSupabase(docs)
    csv_by_doc["D1"] = holder_rows("株主1")
    csv_by_doc["D2"] = RuntimeError("boom")
    csv_by_doc["D3"] = holder_rows("株主3")
    monkeypatch.setattr(ing.Config, "from_env", classmethod(lambda cls: _Cfg()))
    monkeypatch.setattr(ing.EdinetConfig, "from_env", classmethod(lambda cls: None))
    monkeypatch.setattr(ing, "EdinetClient", lambda cfg: FakeClient())
    import supabase

    monkeypatch.setattr(supabase, "create_client", lambda *a: db)
    with pytest.raises(SystemExit) as e:
        ing.main(["--limit", "10"])
    assert e.value.code == 1
    assert {r["doc_id"] for r in db.tables["shareholders"]} == {"D1", "D3"}
    assert "D2" in capsys.readouterr().out


def test_only_target_documents_in_old_first_order(csv_by_doc):
    """対象は有報・訂正有報で code と csv_flag があるものだけ。--limit の件数まで処理する"""
    docs = [
        edoc("A", "1001"),
        edoc("B", "1002", doc_type="160"),
        edoc("C", None),
        edoc("D", "1004", csv_flag=False),
        edoc("E", "1005"),
        edoc("F", "1006"),
    ]
    db = FakeSupabase(docs)
    assert [d["doc_id"] for d in ing.pending_documents(db, 2)] == ["A", "E"]


def test_null_period_end_is_taken_from_csv(csv_by_doc):
    """period_end が null で CSV に CurrentPeriodEndDateDEI があるとき、as_of がその日付で保存される"""
    db = FakeSupabase([edoc("N1", period_end=None, doc_type="130")])
    csv_by_doc["N1"] = [
        csv_row("jpdei_cor:CurrentPeriodEndDateDEI", "FilingDateInstant", "2026-03-31"),
        *holder_rows("株主"),
    ]
    assert ing.ingest(FakeClient(), db, 200) == []
    assert [r["as_of"] for r in db.tables["shareholders"]] == ["2026-03-31"]


def test_no_period_end_anywhere_is_skipped_not_failed(csv_by_doc, capsys):
    """period_end も CSV の期末日も無い書類は保存せず、失敗に数えず（終了コード 0）次に進む"""
    db = FakeSupabase([edoc("N1", period_end=None, doc_type="130"), edoc("N2", code="13020")])
    csv_by_doc["N1"] = holder_rows("株主")
    csv_by_doc["N2"] = holder_rows("株主2")
    assert ing.ingest(FakeClient(), db, 200) == []
    assert {r["doc_id"] for r in db.tables["shareholders"]} == {"N2"}
    assert "期末日が無いため対象外" in capsys.readouterr().out


class _Cfg:
    supabase_url = "u"
    supabase_service_role_key = "k"
