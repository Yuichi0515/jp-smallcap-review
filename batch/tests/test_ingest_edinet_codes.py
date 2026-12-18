import io
import zipfile

import httpx
import pytest

from jpsc.ingest import edinet_codes

HEADER = "ＥＤＩＮＥＴコード,提出者種別,上場区分,証券コード,提出者名"


def make_zip(lines, header=HEADER):
    text = "ダウンロード実行日,2026年12月18日,件数,3件\n" + header + "\n" + "\n".join(lines) + "\n"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("EdinetcodeDlInfo.csv", text.encode("cp932"))
    return buf.getvalue()


class FakeSupabase:
    def __init__(self):
        self.store = {}
        self.calls = []

    def table(self, name):
        assert name == "edinet_codes"
        return self

    def upsert(self, rows, on_conflict):
        assert on_conflict == "edinet_code"
        self.calls.append(len(rows))
        self._rows = rows
        return self

    def execute(self):
        for r in self._rows:
            self.store.setdefault(r["edinet_code"], {}).update(r)


THREE = [
    '"E00012","内国法人・組合","上場","13010","極洋"',
    '"E00013","内国法人・組合","上場","13320","日本水産"',
    '"E00014","内国法人・組合","非上場","","非上場会社"',
]


def test_only_rows_with_sec_code_are_upserted():
    """証券コードがある 2 社だけが edinet_codes に upsert される"""
    db = FakeSupabase()
    edinet_codes.upsert_codes(db, edinet_codes.parse_codelist(make_zip(THREE)))
    assert set(db.store) == {"E00012", "E00013"}


def test_edinet_code_maps_to_sec_code():
    """E00012 → 13010 で入る"""
    db = FakeSupabase()
    edinet_codes.upsert_codes(db, edinet_codes.parse_codelist(make_zip(THREE)))
    assert db.store["E00012"]["code"] == "13010"


def test_existing_mapping_is_overwritten():
    """すでに E00012 → 99990 があるとき、13010 に上書きされる"""
    db = FakeSupabase()
    db.store["E00012"] = {"edinet_code": "E00012", "code": "99990"}
    edinet_codes.upsert_codes(db, edinet_codes.parse_codelist(make_zip(THREE)))
    assert db.store["E00012"]["code"] == "13010"


def test_missing_column_raises_with_found_columns():
    """列「証券コード」が無い CSV のとき、例外になり、見つかった列名が含まれる"""
    data = make_zip(['"E00012","内国法人・組合"'], header="ＥＤＩＮＥＴコード,提出者種別")
    with pytest.raises(RuntimeError) as e:
        edinet_codes.parse_codelist(data)
    assert "提出者種別" in str(e.value)


def test_http_error_includes_status():
    """応答が HTTP 500 のとき、例外のメッセージに HTTP 500 が含まれる"""
    http = httpx.Client(transport=httpx.MockTransport(lambda req: httpx.Response(500, text="boom")))
    with pytest.raises(RuntimeError, match="HTTP 500"):
        edinet_codes.fetch_zip(http)


def test_upsert_is_chunked_by_500():
    """5,000 行の CSV のとき、upsert は 500 行ずつに分かれる"""
    lines = [f'"E{i:05d}","内国法人・組合","上場","{i + 10000:05d}","社{i}"' for i in range(5000)]
    db = FakeSupabase()
    edinet_codes.upsert_codes(db, edinet_codes.parse_codelist(make_zip(lines)))
    assert db.calls == [500] * 10
