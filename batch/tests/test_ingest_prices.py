import httpx
import pytest

from jpsc.ingest import prices
from jpsc.jquants import JQuantsClient, JQuantsConfig

BAR = {
    "Date": "2026-09-01",
    "Code": "13010",
    "O": "4000",
    "H": "4100",
    "L": "3950",
    "C": "4050",
    "Vo": "12000",
    "Va": "48600000",
}


class FakeSupabase:
    def __init__(self, known=("13010",)):
        self.known = list(known)
        self.prices = {}
        self.splits = []
        self.applied = 0
        self.upsert_sizes = []
        self._table = None
        self._op = None
        self._range = None

    def table(self, name):
        self._table = name
        return self

    def rpc(self, name):
        # 日足を保存した後に呼ばれること
        assert name == "apply_stock_splits" and self.prices
        self.applied += 1
        return type("Q", (), {"execute": lambda _s: type("R", (), {"data": 0})()})()

    def select(self, cols):
        self._op = "select"
        return self

    def range(self, start, end):
        self._range = (start, end)
        return self

    def upsert(self, rows, on_conflict):
        if self._table == "stock_splits":
            assert on_conflict == "code,ex_date"
            self.splits.extend(rows)
            rows = []
        else:
            assert (self._table, on_conflict) == ("daily_prices", "code,trade_date")
        self._op = "upsert"
        self._rows = rows
        return self

    def execute(self):
        if self._op == "select":
            start, end = self._range
            data = [{"code": c} for c in self.known[start : end + 1]]
            return type("R", (), {"data": data})()
        self.upsert_sizes.append(len(self._rows))
        for r in self._rows:
            self.prices[(r["code"], r["trade_date"])] = r
        return None


def make_jq(handler):
    http = httpx.Client(transport=httpx.MockTransport(handler))
    return JQuantsClient(JQuantsConfig("k", "light"), http=http, sleep=lambda s: None)


def static_jq(bars):
    return make_jq(lambda r: httpx.Response(200, json={"data": bars}))


def test_bar_is_upserted_into_daily_prices():
    """日足 1 行が daily_prices に指定の値で upsert される"""
    db = FakeSupabase()
    n = prices.ingest_day(static_jq([BAR]), db, "2026-09-01")
    assert n == 1
    row = db.prices[("13010", "2026-09-01")]
    assert row == {
        "code": "13010",
        "trade_date": "2026-09-01",
        "open": 4000,
        "high": 4100,
        "low": 3950,
        "close": 4050,
        "volume": 12000,
        "turnover": 48600000,
    }


def test_null_prices_are_kept_as_null():
    """取引が無く四本値が null の行は null のまま保存される"""
    bar = dict(BAR, O=None, H=None, L=None, C=None, Vo=None, Va=None)
    db = FakeSupabase()
    prices.ingest_day(static_jq([bar]), db, "2026-09-01")
    row = db.prices[("13010", "2026-09-01")]
    assert all(row[k] is None for k in ("open", "high", "low", "close", "volume", "turnover"))


def test_unknown_code_is_skipped_and_logged(capsys):
    """stocks に無い銘柄はスキップして件数をログに出し、止まらない"""
    db = FakeSupabase(known=["13010"])
    n = prices.ingest_day(static_jq([BAR, dict(BAR, Code="99990")]), db, "2026-09-01")
    assert n == 1
    assert list(db.prices) == [("13010", "2026-09-01")]
    assert "1 件" in capsys.readouterr().out


def test_writes_are_chunked_by_500():
    """1,000 件を超える日は 500 件ずつに分けて書き込む"""
    codes = [f"{10000 + i}0" for i in range(1201)]
    db = FakeSupabase(known=codes)
    bars = [dict(BAR, Code=c) for c in codes]
    prices.ingest_day(static_jq(bars), db, "2026-09-01")
    assert db.upsert_sizes == [500, 500, 201]


def test_known_codes_are_read_across_pages():
    """stocks が 1,000 件を超えても全件を読む"""
    codes = [f"{10000 + i}0" for i in range(2500)]
    db = FakeSupabase(known=codes)
    assert prices.known_codes(db) == set(codes)


CAL = [
    {"Date": "2026-08-31", "HolDiv": "1"},
    {"Date": "2026-09-01", "HolDiv": "1"},
    {"Date": "2026-09-02", "HolDiv": "0"},
]


def range_handler(fail_date=None, requested=None):
    def handler(request):
        path = request.url.path
        if path.endswith("/markets/calendar"):
            return httpx.Response(200, json={"data": CAL})
        date = request.url.params["date"]
        if requested is not None:
            requested.append(date)
        if date == fail_date:
            return httpx.Response(500, json={})
        return httpx.Response(200, json={"data": [dict(BAR, Date=date)]})

    return handler


def test_range_ingests_only_business_days():
    """期間指定では HolDiv が 0 以外の日だけ 1 日ずつ取り込む"""
    requested = []
    db = FakeSupabase()
    failed = prices.ingest_range(
        make_jq(range_handler(requested=requested)), db, "2026-08-31", "2026-09-02"
    )
    assert failed == []
    assert requested == ["2026-08-31", "2026-09-01"]
    assert sorted(d for _, d in db.prices) == ["2026-08-31", "2026-09-01"]


def test_range_failure_keeps_earlier_days_and_reports(monkeypatch, capsys):
    """途中の日が失敗しても前の日は保存され、失敗日を表示して終了コード 1"""
    import supabase

    db = FakeSupabase()
    failed = prices.ingest_range(
        make_jq(range_handler(fail_date="2026-09-01")), db, "2026-08-31", "2026-09-02"
    )
    assert failed == ["2026-09-01"]
    assert ("13010", "2026-08-31") in db.prices

    monkeypatch.setenv("SUPABASE_URL", "https://x")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "k")
    monkeypatch.setenv("JQUANTS_API_KEY", "k")
    monkeypatch.setattr(supabase, "create_client", lambda u, k: FakeSupabase())
    monkeypatch.setattr(
        prices, "JQuantsClient", lambda cfg: make_jq(range_handler(fail_date="2026-09-01"))
    )
    with pytest.raises(SystemExit) as e:
        prices.main(["--from", "2026-08-31", "--to", "2026-09-02"])
    assert e.value.code == 1
    assert "2026-09-01" in capsys.readouterr().out


def test_rerun_is_idempotent():
    """同じ期間を再実行しても保存済みの日でエラーにならない（upsert）"""
    db = FakeSupabase()
    jq = make_jq(range_handler())
    prices.ingest_range(jq, db, "2026-08-31", "2026-09-02")
    assert prices.ingest_range(jq, db, "2026-08-31", "2026-09-02") == []
    assert len(db.prices) == 2


def test_cli_single_date(monkeypatch, capsys):
    """--date を指定して実行できる"""
    import supabase

    monkeypatch.setenv("SUPABASE_URL", "https://x")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "k")
    monkeypatch.setenv("JQUANTS_API_KEY", "k")
    monkeypatch.setattr(supabase, "create_client", lambda u, k: FakeSupabase())
    monkeypatch.setattr(prices, "JQuantsClient", lambda cfg: static_jq([BAR]))
    prices.main(["--date", "2026-09-01"])
    assert "1 件" in capsys.readouterr().out


MSG = (
    "Your subscription covers the following dates: 2024-09-18 ~ 2026-09-18. "
    "If you want more data, please check other plans"
)


def test_business_days_clamps_to_subscription_range(capsys):
    """契約の範囲外から始まる期間でも、範囲に切り詰めて取り込み、失敗しない"""
    calls = []

    def handler(request):
        calls.append(dict(request.url.params))
        if request.url.params["from"] < "2024-09-18":
            return httpx.Response(400, json={"message": MSG})
        return httpx.Response(200, json={"data": CAL})

    days = prices.business_days(make_jq(handler), "2024-09-17", "2025-09-16")
    assert days == ["2026-08-31", "2026-09-01"]
    assert calls[1] == {"from": "2024-09-18", "to": "2025-09-16"}
    assert "切り詰め" in capsys.readouterr().out


def test_business_days_raises_when_range_is_entirely_outside():
    """期間が契約の範囲と全く重ならないときは、そのままエラーにする"""
    jq = make_jq(lambda r: httpx.Response(400, json={"message": MSG}))
    with pytest.raises(prices.JQuantsHTTPError):
        prices.business_days(jq, "2020-01-01", "2020-02-01")


def test_business_days_raises_other_http_errors():
    """範囲以外の 400 は切り詰めずにエラーにする"""
    jq = make_jq(lambda r: httpx.Response(400, json={"message": "bad"}))
    with pytest.raises(prices.JQuantsHTTPError):
        prices.business_days(jq, "2026-09-01", "2026-09-02")


def test_split_is_saved_only_on_ex_date():
    """分割と併合の権利落ち日だけ stock_splits に保存し、ライツイシューと未知の銘柄は保存しない"""
    bars = [
        dict(BAR, Code="1", AdjFactor=0.5, ExRT="1"),
        dict(BAR, Code="2", AdjFactor="10.0", ExRT="2"),
        dict(BAR, Code="3", AdjFactor=0.9, ExRT="3"),
        dict(BAR, Code="4", AdjFactor=1.0, ExRT=""),
        dict(BAR, Code="5", AdjFactor=0.5),
    ]
    db = FakeSupabase(known=("1", "2", "3", "4"))
    assert prices.ingest_day(static_jq(bars), db, "2026-09-01") == 4
    expected = [
        {"code": "1", "ex_date": "2026-09-01", "factor": 0.5},
        {"code": "2", "ex_date": "2026-09-01", "factor": 10},
    ]
    assert db.splits == expected
    assert db.applied == 1
    assert len(db.prices) == 4


def test_invalid_factor_is_not_saved():
    """AdjFactor が欠損・0 以下の銘柄は保存しない"""
    bars = [
        dict(BAR, Code="1", AdjFactor=0),
        dict(BAR, Code="2", AdjFactor=-1),
        dict(BAR, Code="3"),
    ]
    db = FakeSupabase(known=("1", "2", "3"))
    prices.ingest_day(static_jq(bars), db, "2026-09-01")
    assert db.splits == []


def test_no_split_day_does_not_write_stock_splits():
    """分割・併合が 1 件も無い日は stock_splits に書き込まない"""
    db = FakeSupabase()
    tables = []
    orig = db.table
    db.table = lambda name: (tables.append(name), orig(name))[1]
    prices.ingest_day(static_jq([dict(BAR, AdjFactor=1.0)]), db, "2026-09-01")
    assert "stock_splits" not in tables


def test_splits_only_does_not_write_prices():
    """splits_only なら日足は書かず、分割・併合の件数を返す"""
    db = FakeSupabase()
    jq = static_jq([dict(BAR, AdjFactor=0.25, ExRT="1")])
    assert prices.ingest_day(jq, db, "2026-09-01", splits_only=True) == 1
    assert db.prices == {}
    assert db.applied == 0
    assert db.splits == [{"code": "13010", "ex_date": "2026-09-01", "factor": 0.25}]


def test_ingest_range_passes_splits_only():
    """ingest_range の splits_only は ingest_day に渡り、日足は書かれない"""

    def handler(request):
        if request.url.path.endswith("/markets/calendar"):
            return httpx.Response(200, json={"data": [{"Date": "2026-09-01", "HolDiv": "1"}]})
        return httpx.Response(200, json={"data": [dict(BAR, AdjFactor=0.5, ExRT="1")]})

    db = FakeSupabase()
    assert prices.ingest_range(make_jq(handler), db, "2026-09-01", "2026-09-01", True) == []
    assert db.prices == {}
    assert len(db.splits) == 1
