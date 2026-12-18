import io
import zipfile

import httpx

from jpsc.edinet import EdinetClient, EdinetConfig
from jpsc.ingest import edinet_balance

CRP = "XBRL_TO_CSV/jpcrp030000-asr-001_X99999-000_2026-03-31_01_2026-06-25.csv"
HEADER = "要素ID\t項目名\tコンテキストID\t相対年度\t連結・個別\t期間・時点\tユニットID\t単位\t値"


def make_zip(assets=True, debt=100, period_end=None):
    lines = [HEADER]
    if period_end:
        lines.append(
            "jpdei_cor:CurrentPeriodEndDateDEI\t\tFilingDateInstant\t提出日時点\t\t時点\t\t\t"
            + period_end
        )
    if assets:
        lines.append("jppfs_cor:Assets\t\tc\t当期末\t連結\t時点\t\t\t1000")
    lines.append(
        "\t".join(
            [
                "jppfs_cor:ShortTermLoansPayable",
                "",
                "c",
                "当期末",
                "連結",
                "時点",
                "",
                "",
                str(debt),
            ]
        )
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(CRP, "\r\n".join(lines).encode("utf-16"))
    return buf.getvalue()


def doc(
    doc_id, submitted="2026-06-25T00:00:00+09:00", code="13010", period_end="2026-03-31", t="120"
):
    return {
        "doc_id": doc_id,
        "code": code,
        "doc_type_code": t,
        "period_end": period_end,
        "submitted_at": submitted,
        "processed": False,
    }


class FakeSupabase:
    def __init__(self, docs, balances=None):
        self.docs = {d["doc_id"]: dict(d) for d in docs}
        self.balances = balances or {}
        self._t = None
        self._filters = {}
        self._limit = None
        self._op = None
        self._range = None
        self.selects = []

    def table(self, name):
        self._t = name
        self._filters = {}
        self._op = None
        self._limit = None
        self._range = None
        self._like = None
        return self

    # 検索の条件は pending_documents の呼び出しに合わせ、未処理の書類だけを返す
    def select(self, cols):
        self._op = "select"
        return self

    def in_(self, *a):
        return self

    @property
    def not_(self):
        return self

    def is_(self, *a):
        return self

    def eq(self, col, val):
        self._filters[col] = val
        return self

    def like(self, col, pattern):
        self._like = (col, pattern.strip("%"))
        return self

    def order(self, col):
        return self

    def limit(self, n):
        self._limit = n
        return self

    def range(self, start, end):
        # PostgREST は 1 回に最大 1000 行までしか返さない
        self._range = (start, min(end, start + 999))
        return self

    def update(self, values):
        self._op = "update"
        self._values = values
        return self

    def upsert(self, row, on_conflict):
        assert on_conflict == "code,period_end"
        self._op = "upsert"
        self._row = row
        return self

    def execute(self):
        if self._t == "edinet_documents" and self._op == "select":
            if self._like:
                col, word = self._like
                pending = [d for d in self.docs.values() if word in (d.get(col) or "")]
            else:
                pending = [d for d in self.docs.values() if not d.get("processed_at")]
            pending.sort(key=lambda d: (d["submitted_at"], d["doc_id"]))
            self.selects.append(self._range)
            if self._range is not None:
                start, end = self._range
                return type("R", (), {"data": pending[start : end + 1]})()
            return type("R", (), {"data": pending[: self._limit]})()
        if self._t == "balance_details" and self._op == "select":
            key = (self._filters["code"], self._filters["period_end"])
            old = self.balances.get(key)
            data = [{"submitted_at": old["submitted_at"]}] if old else []
            return type("R", (), {"data": data})()
        if self._op == "update":
            self.docs[self._filters["doc_id"]].update(self._values)
        elif self._op == "upsert":
            self.balances[(self._row["code"], self._row["period_end"])] = self._row
        return None


def client_for(zips):
    def handler(request):
        doc_id = request.url.path.rsplit("/", 1)[-1]
        body = zips[doc_id]
        if isinstance(body, Exception):
            raise body
        return httpx.Response(200, content=body)

    http = httpx.Client(transport=httpx.MockTransport(handler))
    return EdinetClient(EdinetConfig("k"), http=http, sleep=lambda s: None)


def test_missing_assets_is_error_and_next_document_continues():
    """Assets が無い書類は保存されず process_error が入り、次の書類に進む"""
    db = FakeSupabase(
        [
            doc("S1", submitted="2026-06-01T00:00:00+09:00", code="11110"),
            doc("S2", submitted="2026-06-02T00:00:00+09:00", code="22220"),
        ]
    )
    client = client_for({"S1": make_zip(assets=False), "S2": make_zip()})
    assert edinet_balance.run(client, db, 10) == (1, 1)
    assert ("11110", "2026-03-31") not in db.balances
    assert ("22220", "2026-03-31") in db.balances
    assert "日本基準の貸借対照表が無い" in db.docs["S1"]["process_error"]
    assert db.docs["S1"]["processed_at"]


def test_download_failure_does_not_stop_others():
    """2 件目の download_csv が例外のとき、1 件目と 3 件目は保存され、2 件目は process_error と processed_at が入る"""
    db = FakeSupabase(
        [
            doc("S1", submitted="2026-06-01T00:00:00+09:00", code="11110"),
            doc("S2", submitted="2026-06-02T00:00:00+09:00", code="22220"),
            doc("S3", submitted="2026-06-03T00:00:00+09:00", code="33330"),
        ]
    )
    client = client_for({"S1": make_zip(), "S2": httpx.ConnectError("boom"), "S3": make_zip()})
    assert edinet_balance.run(client, db, 10) == (2, 1)
    assert {k[0] for k in db.balances} == {"11110", "33330"}
    assert db.docs["S2"]["process_error"].startswith("EdinetHTTPError")
    assert db.docs["S2"]["processed_at"]
    assert db.docs["S1"]["process_error"] is None


def test_newer_correction_overwrites():
    """提出が新しい訂正報告書は、保存済みの行を置き換える"""
    old = {"submitted_at": "2026-06-25T00:00:00+09:00", "interest_bearing_debt": 1}
    db = FakeSupabase(
        [doc("S2", submitted="2026-07-10T00:00:00+09:00", t="130")],
        balances={("13010", "2026-03-31"): old},
    )
    edinet_balance.run(client_for({"S2": make_zip(debt=555)}), db, 10)
    assert db.balances[("13010", "2026-03-31")]["interest_bearing_debt"] == 555
    assert db.balances[("13010", "2026-03-31")]["doc_id"] == "S2"


def test_older_document_does_not_overwrite():
    """古い書類を後から処理しても、保存済みの行は置き換わらない"""
    old = {"submitted_at": "2026-07-10T00:00:00+09:00", "interest_bearing_debt": 1}
    db = FakeSupabase(
        [doc("S1", submitted="2026-06-25T00:00:00+09:00")],
        balances={("13010", "2026-03-31"): old},
    )
    assert edinet_balance.run(client_for({"S1": make_zip(debt=555)}), db, 10) == (1, 0)
    assert db.balances[("13010", "2026-03-31")] is old
    assert db.docs["S1"]["processed_at"]


def test_limit_caps_processed_documents():
    """--limit 2 のとき、未処理が 5 件あっても 2 件だけ処理する"""
    docs = [
        doc(f"S{i}", submitted=f"2026-06-0{i}T00:00:00+09:00", code=f"1000{i}") for i in range(1, 6)
    ]
    db = FakeSupabase(docs)
    client = client_for({d["doc_id"]: make_zip() for d in docs})
    assert edinet_balance.run(client, db, 2) == (2, 0)
    assert len(db.balances) == 2
    assert sum(1 for d in db.docs.values() if d.get("processed_at")) == 2


def test_null_period_end_is_taken_from_csv():
    """period_end が null で CSV に CurrentPeriodEndDateDEI があるとき、その日付で balance_details に保存される"""
    db = FakeSupabase([doc("S1", period_end=None, t="130")])
    client = client_for({"S1": make_zip(period_end="2026-03-31")})
    assert edinet_balance.run(client, db, 10) == (1, 0)
    assert db.balances[("13010", "2026-03-31")]["period_end"] == "2026-03-31"


def test_period_end_column_is_preferred_over_csv():
    """edinet_documents.period_end があるときは CSV ではなくその値を使う"""
    db = FakeSupabase([doc("S1", period_end="2026-03-31")])
    client = client_for({"S1": make_zip(period_end="2025-12-31")})
    edinet_balance.run(client, db, 10)
    assert list(db.balances) == [("13010", "2026-03-31")]


def test_no_period_end_anywhere_is_skipped_not_failed():
    """period_end も CSV の期末日も無い書類は、process_error に「期末日が無いため対象外」が入り、失敗に数えない"""
    db = FakeSupabase([doc("S1", period_end=None, t="130")])
    assert edinet_balance.run(client_for({"S1": make_zip()}), db, 10) == (0, 0)
    assert db.balances == {}
    assert "期末日が無いため対象外" in db.docs["S1"]["process_error"]
    assert db.docs["S1"]["processed_at"]


def test_retry_errors_selects_only_period_end_errors():
    """--retry-errors のとき、「period_end が無い」で処理済みの書類は対象になり、「日本基準の貸借対照表が無い」は対象にならない"""
    done = "2026-12-01T00:00:00+00:00"
    retry = doc("S1", period_end=None, t="130")
    retry.update(processed_at=done, process_error="ValueError: period_end が無い")
    other = doc("S2", code="22220")
    other.update(processed_at=done, process_error="ValueError: 日本基準の貸借対照表が無い")
    db = FakeSupabase([retry, other])
    ids = [d["doc_id"] for d in edinet_balance.pending_documents(db, 10, retry_errors=True)]
    assert ids == ["S1"]
    client = client_for({"S1": make_zip(period_end="2026-03-31")})
    assert edinet_balance.run(client, db, 10, retry_errors=True) == (1, 0)
    assert db.docs["S1"]["process_error"] is None


def many_docs(n, error=False):
    docs = []
    for i in range(n):
        d = doc(
            f"D{i:05d}",
            submitted=f"2026-06-01T{i // 3600:02d}:{i // 60 % 60:02d}:{i % 60:02d}+09:00",
        )
        if error:
            d["process_error"] = "period_end が見つかりません"
        docs.append(d)
    return docs


def test_limit_2000_with_2500_pending_reads_two_pages():
    """未処理 2,500 件で --limit 2000 のとき、2,000 件が対象になり select は 1000、1000 の 2 回"""
    db = FakeSupabase(many_docs(2500))
    rows = edinet_balance.pending_documents(db, 2000)
    assert len(rows) == 2000
    assert db.selects == [(0, 999), (1000, 1999)]


def test_300_pending_with_limit_2000_reads_once():
    """未処理 300 件で --limit 2000 のとき、300 件が対象になり select は 1 回"""
    db = FakeSupabase(many_docs(300))
    assert len(edinet_balance.pending_documents(db, 2000)) == 300
    assert len(db.selects) == 1


def test_limit_1500_stops_at_1500():
    """--limit 1500 のとき、1,500 件で止まる"""
    db = FakeSupabase(many_docs(2500))
    assert len(edinet_balance.pending_documents(db, 1500)) == 1500
    assert db.selects == [(0, 999), (1000, 1499)]


def test_retry_errors_also_pages():
    """--retry-errors のときも、同じようにページを分けて取る"""
    db = FakeSupabase(many_docs(2500, error=True))
    assert len(edinet_balance.pending_documents(db, 2000, retry_errors=True)) == 2000
    assert db.selects == [(0, 999), (1000, 1999)]


def test_order_is_oldest_submitted_first_across_pages():
    """並び順が submitted_at の古い順のまま"""
    db = FakeSupabase(many_docs(1200)[::-1])
    rows = edinet_balance.pending_documents(db, 1100)
    keys = [r["submitted_at"] for r in rows]
    assert keys == sorted(keys)
    assert len({r["doc_id"] for r in rows}) == 1100
