import httpx
import pytest

from jpsc.ingest import financials
from jpsc.jquants import JQuantsClient, JQuantsConfig

ITEM = {
    "DiscDate": "2026-08-07",
    "Code": "13010",
    "DiscNo": "20260807400000",
    "DocType": "1QFinancialStatements_Consolidated_JP",
    "CurPerType": "1Q",
    "CurPerEn": "2026-06-30",
    "CurFYEn": "2027-03-31",
    "Sales": "60000000000",
    "OP": "1500000000",
    "NP": "1000000000",
    "TA": "150000000000",
    "Eq": "60000000000",
    "ShEq": "58000000000",
    "CashEq": "8000000000",
    "CFO": "",
    "ShOutFY": "10950000",
    "TrShFY": "50000",
    "FSales": "250000000000",
    "FNP": "5000000000",
    "FDivAnn": "120",
}


class FakeSupabase:
    def __init__(self, known=("13010",)):
        self.known = list(known)
        self.rows = {}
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
        assert self._table == "financial_statements"
        assert on_conflict == "code,disclosed_date,period_type"
        self._op = "upsert"
        self._rows = rows
        return self

    def execute(self):
        if self._op == "select":
            start, end = self._range
            return type("R", (), {"data": [{"code": c} for c in self.known[start : end + 1]]})()
        for r in self._rows:
            self.rows[(r["code"], r["disclosed_date"], r["period_type"])] = r
        return None


def make_jq(handler):
    http = httpx.Client(transport=httpx.MockTransport(handler))
    return JQuantsClient(JQuantsConfig("k", "light"), http=http, sleep=lambda s: None)


def static_jq(items):
    return make_jq(lambda r: httpx.Response(200, json={"data": items}))


def test_summary_is_upserted_into_financial_statements():
    """応答 1 件が financial_statements に指定の値で upsert され、元の応答が raw に入る"""
    db = FakeSupabase()
    assert financials.ingest_day(static_jq([ITEM]), db, "2026-08-07") == 1
    row = db.rows[("13010", "2026-08-07", "1Q")]
    expected = {
        "code": "13010",
        "disclosed_date": "2026-08-07",
        "period_type": "1Q",
        "period_end": "2026-06-30",
        "fiscal_year_end": "2027-03-31",
        "sales": 60000000000,
        "op_income": 1500000000,
        "net_profit": 1000000000,
        "total_assets": 150000000000,
        "equity": 60000000000,
        "shareholders_equity": 58000000000,
        "cash_eq": 8000000000,
        "cfo": None,
        "shares_outstanding": 10950000,
        "treasury_shares": 50000,
        "forecast_sales": 250000000000,
        "forecast_net_profit": 5000000000,
        "forecast_dividend_annual": 120,
    }
    for key, value in expected.items():
        assert row[key] == value, key
    assert row["disc_no"] == "20260807400000"
    assert row["raw"] == ITEM


def test_empty_numeric_becomes_null():
    """空文字の数値は null として保存され、エラーにならない"""
    db = FakeSupabase()
    financials.ingest_day(static_jq([dict(ITEM, CFO="", Sales="", FOP="")]), db, "2026-08-07")
    row = db.rows[("13010", "2026-08-07", "1Q")]
    assert row["cfo"] is None and row["sales"] is None and row["forecast_op_income"] is None


def test_larger_disc_no_wins_for_same_key():
    """同じ銘柄・開示日・期間種別が 2 件あるとき、DiscNo が大きい方が残る"""
    old = dict(ITEM, DiscNo="20260807400000", Sales="1")
    new = dict(ITEM, DiscNo="20260807500000", Sales="2")
    for items in ([old, new], [new, old]):
        db = FakeSupabase()
        assert financials.ingest_day(static_jq(items), db, "2026-08-07") == 1
        row = db.rows[("13010", "2026-08-07", "1Q")]
        assert row["sales"] == 2 and row["disc_no"] == "20260807500000"


def test_unknown_code_is_skipped():
    """stocks に無い銘柄はスキップして止まらない"""
    db = FakeSupabase(known=["13010"])
    n = financials.ingest_day(static_jq([ITEM, dict(ITEM, Code="99990")]), db, "2026-08-07")
    assert n == 1
    assert list(db.rows) == [("13010", "2026-08-07", "1Q")]


CAL = [
    {"Date": "2026-08-06", "HolDiv": "1"},
    {"Date": "2026-08-07", "HolDiv": "1"},
    {"Date": "2026-08-08", "HolDiv": "0"},
]


def range_handler(requested):
    def handler(request):
        if request.url.path.endswith("/markets/calendar"):
            return httpx.Response(200, json={"data": CAL})
        date = request.url.params["date"]
        requested.append(date)
        return httpx.Response(200, json={"data": [dict(ITEM, DiscDate=date)]})

    return handler


def test_range_ingests_each_business_day():
    """--from/--to では営業日ごとに date を指定して取り込む"""
    requested = []
    db = FakeSupabase()
    failed = financials.ingest_range(
        make_jq(range_handler(requested)), db, "2026-08-06", "2026-08-08"
    )
    assert failed == []
    assert requested == ["2026-08-06", "2026-08-07"]
    assert len(db.rows) == 2


def test_failure_log_includes_error_message(capsys):
    """失敗した日のログに、例外の種類だけでなく本文（原因）が出る"""

    class FailingSupabase(FakeSupabase):
        def execute(self):
            if self._op == "upsert":
                raise RuntimeError("column financial_statements.disc_no does not exist")
            return super().execute()

    failed = financials.ingest_range(
        make_jq(range_handler([])), FailingSupabase(), "2026-08-06", "2026-08-08"
    )
    assert failed == ["2026-08-06", "2026-08-07"]
    out = capsys.readouterr().out
    assert "RuntimeError: column financial_statements.disc_no does not exist" in out


def _patch_cli(monkeypatch, jq):
    import supabase

    monkeypatch.setenv("SUPABASE_URL", "https://x")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "k")
    monkeypatch.setenv("JQUANTS_API_KEY", "k")
    monkeypatch.setattr(supabase, "create_client", lambda u, k: FakeSupabase())
    monkeypatch.setattr(financials, "JQuantsClient", lambda cfg: jq)


def test_cli_single_date(monkeypatch, capsys):
    """python -m jpsc.ingest.financials --date で実行できる"""
    _patch_cli(monkeypatch, static_jq([ITEM]))
    financials.main(["--date", "2026-08-07"])
    assert "1 件" in capsys.readouterr().out


def test_cli_range(monkeypatch, capsys):
    """--from と --to で実行できる"""
    _patch_cli(monkeypatch, make_jq(range_handler([])))
    financials.main(["--from", "2026-08-06", "--to", "2026-08-08"])
    assert "2026-08-07: 1 件" in capsys.readouterr().out


def test_cli_requires_date_or_range():
    """日付の指定が無いと使い方のエラーになる"""
    with pytest.raises(SystemExit):
        financials.main([])
