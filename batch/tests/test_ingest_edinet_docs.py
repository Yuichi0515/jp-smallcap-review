import httpx
import pytest

from jpsc.edinet import EdinetClient, EdinetConfig
from jpsc.ingest import edinet_docs


def doc(doc_id="S1", doc_type="120", **kwargs):
    base = {
        "docID": doc_id,
        "edinetCode": "E00012",
        "secCode": "13010",
        "issuerEdinetCode": None,
        "docTypeCode": doc_type,
        "filerName": "テスト株式会社",
        "periodStart": "2026-04-01",
        "periodEnd": "2026-09-30",
        "submitDateTime": "2026-12-15 15:30",
        "docDescription": "有価証券報告書",
        "withdrawalStatus": "0",
        "csvFlag": "1",
    }
    base.update(kwargs)
    return base


class FakeSupabase:
    def __init__(self, known=("13010",), edinet_codes=None):
        self.known = list(known)
        self.edinet_codes = dict(edinet_codes or {})
        self.tables = {"edinet_documents": {}, "edinet_codes": {}}
        self._table = None
        self._op = None

    def table(self, name):
        self._table = name
        return self

    def select(self, cols):
        self._op = "select"
        return self

    def range(self, start, end):
        self._range = (start, end)
        return self

    def upsert(self, rows, on_conflict):
        assert on_conflict in ("doc_id", "edinet_code")
        self._op = "upsert"
        self._rows = rows
        self._key = on_conflict
        return self

    def execute(self):
        if self._op == "select":
            start, end = self._range
            if self._table == "edinet_codes":
                rows = [{"edinet_code": k, "code": v} for k, v in self.edinet_codes.items()]
                return type("R", (), {"data": rows[start : end + 1]})()
            return type("R", (), {"data": [{"code": c} for c in self.known[start : end + 1]]})()
        store = self.tables[self._table]
        for r in self._rows:
            # 既存の行は、渡した列だけ更新する（processed_at などは残る）
            store.setdefault(r[self._key], {}).update(r)
        return None


def make_client(handler):
    http = httpx.Client(transport=httpx.MockTransport(handler))
    return EdinetClient(EdinetConfig("k"), http=http, sleep=lambda s: None)


def static_client(items):
    body = {"metadata": {"status": "200"}, "results": items}
    return make_client(lambda r: httpx.Response(200, json=body))


def run(items, db=None, date="2026-12-15"):
    db = db or FakeSupabase()
    n = edinet_docs.ingest_day(static_client(items), db, date)
    return db, n


def test_only_target_doc_types_are_saved():
    """書類一覧に 120、350、030 の 3 件があるとき、120 と 350 の 2 件だけが保存される"""
    items = [doc("A", "120"), doc("B", "350"), doc("C", "030")]
    db, n = run(items)
    assert n == 2
    assert set(db.tables["edinet_documents"]) == {"A", "B"}


def test_withdrawn_documents_are_not_saved():
    """withdrawalStatus が "1" の書類は保存されない"""
    db, _ = run([doc("A"), doc("B", withdrawalStatus="1")])
    assert set(db.tables["edinet_documents"]) == {"A"}


def test_code_only_when_in_stocks():
    """stocks に有る secCode は code に入り、無いときは code が null で sec_code は残る"""
    items = [doc("A", secCode="13010"), doc("B", secCode="99990", edinetCode="E2")]
    db, _ = run(items)
    docs = db.tables["edinet_documents"]
    assert docs["A"]["code"] == "13010"
    assert docs["B"]["code"] is None
    assert docs["B"]["sec_code"] == "99990"


def test_edinet_codes_upserted_only_with_sec_code():
    """secCode と edinetCode がある行だけ edinet_codes に入り、secCode が null の行は入らない"""
    items = [doc("A"), doc("B", secCode=None, edinetCode="E3")]
    db, _ = run(items)
    codes = db.tables["edinet_codes"]
    assert set(codes) == {"E00012"}
    assert codes["E00012"]["code"] == "13010"


def test_submitted_at_is_japan_time():
    """submitDateTime は日本時間として保存される"""
    db, _ = run([doc("A", submitDateTime="2026-12-15 15:30")])
    assert db.tables["edinet_documents"]["A"]["submitted_at"] == "2026-12-15T15:30:00+09:00"


def test_csv_flag_is_boolean():
    """csvFlag が "1" なら true、"0" なら false"""
    db, _ = run([doc("A", csvFlag="1"), doc("B", csvFlag="0")])
    docs = db.tables["edinet_documents"]
    assert docs["A"]["csv_flag"] is True
    assert docs["B"]["csv_flag"] is False


def test_reingest_keeps_processed_at():
    """同じ日を 2 回取り込んでも行は重複せず、processed_at が消えない"""
    db = FakeSupabase()
    run([doc("A")], db)
    db.tables["edinet_documents"]["A"]["processed_at"] = "2026-12-16T00:00:00+00:00"
    run([doc("A")], db)
    docs = db.tables["edinet_documents"]
    assert len(docs) == 1
    assert docs["A"]["processed_at"] == "2026-12-16T00:00:00+00:00"
    assert "processed_at" not in edinet_docs.to_row(doc("A"), "2026-12-15", set())
    assert "process_error" not in edinet_docs.to_row(doc("A"), "2026-12-15", set())


def test_range_uses_calendar_days_and_reports_failures(capsys):
    """12 日、13 日（土）、14 日を取りにいき、13 日だけ失敗したとき、残りは保存され 13 日が出力される"""
    seen = []

    def handler(request):
        date = request.url.params["date"]
        seen.append(date)
        if date == "2026-12-13":
            return httpx.Response(500, text="boom")
        item = doc(f"S{date}")
        return httpx.Response(200, json={"metadata": {"status": "200"}, "results": [item]})

    db = FakeSupabase()
    failed = edinet_docs.ingest_range(make_client(handler), db, "2026-12-12", "2026-12-14")
    assert seen == ["2026-12-12", "2026-12-13", "2026-12-14"]
    assert failed == ["2026-12-13"]
    assert set(db.tables["edinet_documents"]) == {"S2026-12-12", "S2026-12-14"}

    assert "失敗しました" in capsys.readouterr().out


def test_main_exit_code_and_failed_date(monkeypatch, capsys):
    """失敗した日があると、終了コードが 1 になり、失敗した日付が出力される"""
    monkeypatch.setattr(edinet_docs, "ingest_range", lambda *a: ["2026-12-13"])
    monkeypatch.setattr(edinet_docs.Config, "from_env", classmethod(lambda cls: _Cfg()))
    monkeypatch.setattr(edinet_docs.EdinetConfig, "from_env", classmethod(lambda cls: None))
    monkeypatch.setattr(edinet_docs, "EdinetClient", lambda cfg: None)
    import supabase

    monkeypatch.setattr(supabase, "create_client", lambda *a: object())
    with pytest.raises(SystemExit) as e:
        edinet_docs.main(["--from", "2026-12-12", "--to", "2026-12-14"])
    assert e.value.code == 1
    assert "2026-12-13" in capsys.readouterr().out


class _Cfg:
    supabase_url = "u"
    supabase_service_role_key = "k"


def test_date_and_from_conflict():
    """--date と --from を同時に指定すると引数のエラーになる"""
    with pytest.raises(SystemExit) as e:
        edinet_docs.main(["--date", "2026-12-15", "--from", "2026-12-12", "--to", "2026-12-14"])
    assert e.value.code == 2


def tob(doc_id="T1", doc_type="240", **kwargs):
    base = {
        "edinetCode": "E99999",
        "secCode": None,
        "docDescription": "公開買付届出書",
        "subjectEdinetCode": "E00001",
    }
    base.update(kwargs)
    return doc(doc_id, doc_type, **base)


def test_tender_offer_types_are_target():
    """TARGET_DOC_TYPES に 240 と 290 が入り、既存の 6 種類も残る"""
    assert {"240", "290"} <= edinet_docs.TARGET_DOC_TYPES
    assert {"120", "130", "160", "170", "350", "360"} <= edinet_docs.TARGET_DOC_TYPES


def test_to_row_subject_edinet_code():
    """subjectEdinetCode が subject_edinet_code に入り、空なら null になる"""
    assert edinet_docs.to_row(tob(), "2026-12-15", set())["subject_edinet_code"] == "E00001"
    row = edinet_docs.to_row(tob(subjectEdinetCode=""), "2026-12-15", set())
    assert row["subject_edinet_code"] is None
    assert edinet_docs.to_row(doc(), "2026-12-15", set())["subject_edinet_code"] is None


def test_240_code_is_subject_company():
    """240 で subject が E00001 → 12340 で stocks にあるとき、code は 12340（提出者ではない）"""
    db = FakeSupabase(known=("12340", "13010"), edinet_codes={"E00001": "12340"})
    db, _ = run([tob(secCode="13010")], db)
    row = db.tables["edinet_documents"]["T1"]
    assert row["code"] == "12340"
    assert row["subject_edinet_code"] == "E00001"


def test_240_code_null_when_subject_unknown():
    """240 で subjectEdinetCode が edinet_codes に無いとき、code は null"""
    db = FakeSupabase(known=("12340", "13010"), edinet_codes={"E00777": "12340"})
    db, _ = run([tob(secCode="13010")], db)
    assert db.tables["edinet_documents"]["T1"]["code"] is None


def test_240_code_null_when_not_in_stocks():
    """240 で対応先の銘柄が stocks に無いとき、code は null"""
    db = FakeSupabase(known=("13010",), edinet_codes={"E00001": "12340"})
    db, _ = run([tob()], db)
    assert db.tables["edinet_documents"]["T1"]["code"] is None


def test_290_code_is_sec_code():
    """290 で secCode が 12340 で stocks にあるとき、code は 12340"""
    db = FakeSupabase(known=("12340",))
    db, _ = run([tob("O1", "290", secCode="12340", subjectEdinetCode=None)], db)
    assert db.tables["edinet_documents"]["O1"]["code"] == "12340"


def test_existing_types_code_unchanged_by_subject():
    """120 と 350 は subjectEdinetCode があっても、これまでどおり secCode で code が決まる"""
    db = FakeSupabase(known=("13010", "12340"), edinet_codes={"E00001": "12340"})
    db, _ = run([doc("A", "120", subjectEdinetCode="E00001"), doc("B", "350")], db)
    docs = db.tables["edinet_documents"]
    assert docs["A"]["code"] == "13010"
    assert docs["B"]["code"] == "13010"


def test_readers_exclude_tender_offer_types():
    """有報・大量保有の読み取りの DOC_TYPES に 240 と 290 は入らない"""
    from jpsc.ingest import edinet_balance, edinet_holders, edinet_large

    for mod in (edinet_balance, edinet_holders, edinet_large):
        assert not {"240", "250", "260", "270", "290"} & set(mod.DOC_TYPES)


def test_withdrawal_250_260_270_target():
    """TARGET_DOC_TYPES に 250・260・270 が入り、既存の種別も残る"""
    assert {"250", "260", "270"} <= edinet_docs.TARGET_DOC_TYPES
    assert {"120", "130", "160", "170", "350", "360", "240", "290"} <= edinet_docs.TARGET_DOC_TYPES


def test_260_code_is_subject_company():
    """260 で subject が E00001 → 13010 で 13010 が既知のとき、code は 13010（提出者は使わない）"""
    db = FakeSupabase(known=("12340", "13010"), edinet_codes={"E00001": "13010"})
    db, _ = run([tob("W1", "260", secCode="12340")], db)
    assert db.tables["edinet_documents"]["W1"]["code"] == "13010"


@pytest.mark.parametrize("doc_type", ["250", "270"])
def test_250_270_code_is_subject_company(doc_type):
    """250 と 270 のときも、対象会社の銘柄が code に入る"""
    db = FakeSupabase(known=("12340", "13010"), edinet_codes={"E00001": "13010"})
    db, _ = run([tob("W1", doc_type, secCode="12340")], db)
    assert db.tables["edinet_documents"]["W1"]["code"] == "13010"


def test_270_code_null_when_subject_empty():
    """270 で subjectEdinetCode が空のとき、code は null でエラーにならない"""
    db = FakeSupabase(known=("12340",), edinet_codes={"E00001": "12340"})
    db, _ = run([tob("W1", "270", secCode="12340", subjectEdinetCode="")], db)
    assert db.tables["edinet_documents"]["W1"]["code"] is None


def test_300_not_ingested():
    """300 など対象外の書類は取り込まれない"""
    db = FakeSupabase(known=("12340",))
    db, _ = run([tob("X1", "300", secCode="12340")], db)
    assert "X1" not in db.tables["edinet_documents"]
