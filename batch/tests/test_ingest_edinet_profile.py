from datetime import date

import pytest

from jpsc.edinet_profile import Profile
from jpsc.ingest import edinet_profile as ing


class Query:
    def __init__(self, db, table):
        self.db, self.name = db, table
        self.op = "select"
        self.filters = {}
        self.rng = None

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

    def upsert(self, row, on_conflict=None):
        self.op = "upsert"
        self.row = row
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
        if self.op == "upsert":
            key = (self.row["code"], self.row["period_end"])
            table[:] = [r for r in table if (r["code"], r["period_end"]) != key]
            table.append(self.row)
            return None
        data = [r for r in table if self._match(r)]
        if self.rng:
            data = data[self.rng[0] : self.rng[1] + 1]
        return type("R", (), {"data": data})()


class FakeSupabase:
    def __init__(self, docs, profiles=()):
        self.tables = {"edinet_documents": list(docs), "company_profiles": list(profiles)}

    def table(self, name):
        return Query(self, name)


class FakeClient:
    def download_csv(self, doc_id):
        return doc_id.encode()


def edoc(doc_id, code="13010", period_end="2026-03-31", doc_type="120", csv_flag=True, at="T1"):
    return {
        "doc_id": doc_id,
        "code": code,
        "period_end": period_end,
        "doc_type_code": doc_type,
        "csv_flag": csv_flag,
        "submitted_at": at,
    }


FULL = Profile(date(2000, 4, 1), "山田太郎", True, "当社を創業", 41.5)
EMPTY = Profile(None, None, None, None, None)


@pytest.fixture
def parsed(monkeypatch):
    """doc_id ごとの取り出し結果（または読み取りの例外）を差し替える。"""
    data = {}

    def fake_read(raw):
        v = data[raw.decode()]
        if isinstance(v, Exception):
            raise v
        return [{"element_id": "X", "context_id": "", "value": raw.decode()}]

    monkeypatch.setattr(ing, "read_csv_zip", fake_read)
    monkeypatch.setattr(ing, "parse_profile", lambda rows: data[rows[0]["value"]])
    return data


@pytest.fixture
def run_main(monkeypatch):
    """main を偽の Supabase と EDINET クライアントで動かす。"""

    def run(db, argv):
        class Cfg:
            supabase_url = ""
            supabase_service_role_key = ""

        monkeypatch.setattr(ing.Config, "from_env", staticmethod(lambda: Cfg()))
        monkeypatch.setattr(ing.EdinetConfig, "from_env", staticmethod(lambda: None))
        monkeypatch.setattr(ing, "EdinetClient", lambda cfg: FakeClient())
        import supabase

        monkeypatch.setattr(supabase, "create_client", lambda *a: db)
        ing.main(argv)

    return run


def test_pending_newest_first_and_filtered():
    """未処理の有報（120、130、csv_flag、code と submitted_at あり）を提出の新しい順に最大 N 件読む"""
    db = FakeSupabase(
        [
            edoc("A", at="T1"),
            edoc("B", code="13020", at="T3"),
            edoc("C", code="13030", at="T2"),
            edoc("D", doc_type="140", code="1"),
            edoc("E", csv_flag=False, code="2"),
            edoc("F", code=None, at="T9"),
            edoc("G", code="3", at=None),
            edoc("H", code="13040", doc_type="130", at="T0"),
        ]
    )
    assert [d["doc_id"] for d in ing.pending_documents(db, 3)] == ["B", "C", "A"]
    assert "H" in [d["doc_id"] for d in ing.pending_documents(db, 10)]


def test_upsert_one_row_with_null_fields(parsed):
    """1 書類につき 1 行を upsert し、取れない項目は null のまま行を作る。処理済みは読み直さない"""
    parsed["A"] = EMPTY
    parsed["B"] = FULL
    db = FakeSupabase([edoc("A", code="1"), edoc("B", code="2")])
    failed, n, counts = ing.ingest(FakeClient(), db, 10)
    rows = {r["doc_id"]: r for r in db.tables["company_profiles"]}
    assert failed == [] and n == 2
    assert rows["A"]["listed_on"] is None and rows["A"]["average_age"] is None
    assert rows["B"]["listed_on"] == "2000-04-01" and rows["B"]["average_age"] == 41.5
    assert counts["平均年齢"] == 1 and counts["上場日"] == 1
    assert ing.pending_documents(db, 10) == []


def test_older_document_does_not_overwrite(parsed):
    """同じ (code, period_end) で提出の新しい書類が保存済みなら、古い書類で上書きしない"""
    parsed["OLD"] = FULL
    saved = {"code": "1", "period_end": "2026-03-31", "doc_id": "NEW", "submitted_at": "T5"}
    db = FakeSupabase([edoc("OLD", code="1", at="T1")], [saved])
    assert ing.pending_documents(db, 10) == []
    # 書類一覧の期末日が空で事前に除外できなくても、保存時に守る
    doc = edoc("OLD", code="1", period_end=None, at="T1")
    ing.save_document(FakeClient(), db, doc | {"period_end": "2026-03-31"})
    assert db.tables["company_profiles"] == [saved]


def test_newer_document_overwrites(parsed):
    """提出の新しい書類は、保存済みの古い行を置き換える"""
    parsed["NEW"] = FULL
    old = {"code": "1", "period_end": "2026-03-31", "doc_id": "OLD", "submitted_at": "T1"}
    db = FakeSupabase([edoc("NEW", code="1", at="T5")], [old])
    ing.ingest(FakeClient(), db, 10)
    assert [r["doc_id"] for r in db.tables["company_profiles"]] == ["NEW"]


def test_failures_continue_and_exit_code(parsed, capsys, run_main):
    """期末日なし・読み取り失敗は doc_id と理由を出して次へ進み、失敗が 1 件でもあれば終了コード 1"""
    parsed["A"] = RuntimeError("壊れた CSV")
    parsed["B"] = EMPTY
    parsed["C"] = FULL
    db = FakeSupabase(
        [
            edoc("A", code="1", at="T3"),
            edoc("B", code="2", period_end=None, at="T2"),
            edoc("C", code="3", at="T1"),
        ]
    )
    with pytest.raises(SystemExit) as e:
        run_main(db, ["--limit", "5"])
    out = capsys.readouterr().out
    assert e.value.code == 1
    assert "A: 失敗しました" in out and "壊れた CSV" in out
    assert "B: 期末日が無いため対象外" in out
    assert [r["doc_id"] for r in db.tables["company_profiles"]] == ["C"]


def test_summary_counts(parsed, capsys, run_main):
    """最後に、処理した件数と、項目ごとに取れた件数を 1 行ずつ出す"""
    parsed["A"] = FULL
    parsed["B"] = EMPTY
    run_main(FakeSupabase([edoc("A", code="1"), edoc("B", code="2")]), [])
    out = capsys.readouterr().out
    assert "処理した件数: 2" in out
    assert "平均年齢 1/2" in out and "上場日 1/2" in out


def test_inspect_does_not_save(monkeypatch, capsys):
    """--inspect は保存せず、該当する要素 ID と値の先頭 80 字、取り出した結果を出す"""
    rows = [
        {"element_id": "jpcrp_cor:AverageAgeYears", "context_id": "c", "value": "あ" * 100},
        {"element_id": "jpcrp_cor:Other", "context_id": "c", "value": "無関係"},
    ]
    monkeypatch.setattr(ing, "read_csv_zip", lambda raw: rows)
    monkeypatch.setattr(ing, "parse_profile", lambda r: EMPTY)
    monkeypatch.setattr(ing.EdinetConfig, "from_env", staticmethod(lambda: None))
    monkeypatch.setattr(ing, "EdinetClient", lambda cfg: FakeClient())
    ing.main(["--inspect", "S100X"])
    out = capsys.readouterr().out
    assert "jpcrp_cor:AverageAgeYears" in out and "あ" * 80 in out and "あ" * 81 not in out
    assert "Other" not in out and "Profile(" in out
