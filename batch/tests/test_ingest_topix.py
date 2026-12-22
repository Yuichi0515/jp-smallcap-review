import httpx
import pytest

from jpsc.ingest import topix
from jpsc.jquants import JQuantsClient, JQuantsConfig

BAR = {"Date": "2026-09-01", "O": "2800", "H": "2830.5", "L": "2790", "C": "2820"}


class FakeSupabase:
    def __init__(self):
        self.rows = {}
        self.upsert_sizes = []

    def table(self, name):
        assert name == "index_prices"
        self._f = {}
        return self

    def select(self, cols):
        return self

    def eq(self, col, val):
        self._f["eq"] = val
        return self

    def gte(self, col, val):
        self._f["gte"] = val
        return self

    def lte(self, col, val):
        self._f["lte"] = val
        return self

    def order(self, col):
        return self

    def range(self, start, end):
        self._f["range"] = (start, end)
        return self

    def upsert(self, rows, on_conflict):
        assert on_conflict == "index_code,trade_date"
        self._rows = rows
        self._f["upsert"] = True
        return self

    def execute(self):
        if self._f.get("upsert"):
            self.upsert_sizes.append(len(self._rows))
            for r in self._rows:
                self.rows[(r["index_code"], r["trade_date"])] = r
            return None
        f = self._f
        data = [
            {"trade_date": d, "close": r["close"]}
            for (c, d), r in sorted(self.rows.items())
            if c == f["eq"] and f["gte"] <= d <= f["lte"]
        ]
        s, e = f["range"]
        return type("R", (), {"data": data[s : e + 1]})()


def make_jq(handler):
    http = httpx.Client(transport=httpx.MockTransport(handler))
    return JQuantsClient(JQuantsConfig("secret-key", "light"), http=http, sleep=lambda s: None)


def test_topix_bars_are_upserted_as_topix():
    """TOPIX の四本値が index_code=TOPIX で upsert され、期間が from/to で渡る"""
    seen = []

    def handler(request):
        seen.append((request.url.path, dict(request.url.params)))
        return httpx.Response(200, json={"data": [BAR]})

    db = FakeSupabase()
    n = topix.ingest_topix(make_jq(handler), db, "2026-09-01", "2026-09-02")
    assert n == 1
    assert seen == [("/v2/indices/bars/daily/topix", {"from": "2026-09-01", "to": "2026-09-02"})]
    assert db.rows[("TOPIX", "2026-09-01")] == {
        "index_code": "TOPIX",
        "trade_date": "2026-09-01",
        "open": 2800,
        "high": 2830.5,
        "low": 2790,
        "close": 2820,
    }


def test_rerun_is_idempotent_and_paged_data_is_joined():
    """ページをまたぐ応答も取り込め、再実行しても件数は増えない"""

    def handler(request):
        if "pagination_key" in request.url.params:
            return httpx.Response(200, json={"data": [dict(BAR, Date="2026-09-02")]})
        return httpx.Response(200, json={"data": [BAR], "pagination_key": "p"})

    db = FakeSupabase()
    jq = make_jq(handler)
    assert topix.ingest_topix(jq, db, "2026-09-01", "2026-09-02") == 2
    topix.ingest_topix(jq, db, "2026-09-01", "2026-09-02")
    assert len(db.rows) == 2


def test_load_topix_returns_close_by_date():
    """load_topix は期間内の {営業日: 終値} を返し、終値が無い日は含めない"""
    db = FakeSupabase()
    topix.ingest_topix(
        make_jq(
            lambda r: httpx.Response(
                200,
                json={
                    "data": [
                        BAR,
                        dict(BAR, Date="2026-09-02", C="2830"),
                        dict(BAR, Date="2026-09-03", C=None),
                        dict(BAR, Date="2026-09-10", C="2900"),
                    ]
                },
            )
        ),
        db,
        "2026-09-01",
        "2026-09-10",
    )
    assert topix.load_topix(db, "2026-09-01", "2026-09-05") == {
        "2026-09-01": 2820.0,
        "2026-09-02": 2830.0,
    }


def test_load_topix_reads_across_pages():
    """1,000 件を超えても全件を読む"""
    db = FakeSupabase()
    for i in range(2500):
        d = f"{2000 + i // 365}-{(i % 365) // 31 + 1:02d}-{(i % 31) + 1:02d}"
        db.rows[("TOPIX", d)] = {"close": 1000 + i}
    assert len(topix.load_topix(db, "0000-01-01", "9999-12-31")) == len(db.rows)


def test_http_error_exits_1_with_one_line_without_key(monkeypatch, capsys):
    """403 などのときは理由を 1 行出して終了コード 1。鍵の値は出さない"""
    import supabase

    monkeypatch.setenv("SUPABASE_URL", "https://x")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "k")
    monkeypatch.setenv("JQUANTS_API_KEY", "secret-key")
    monkeypatch.setattr(supabase, "create_client", lambda u, k: FakeSupabase())
    monkeypatch.setattr(
        topix,
        "JQuantsClient",
        lambda cfg: make_jq(lambda r: httpx.Response(403, text="forbidden secret-key\nplan")),
    )
    with pytest.raises(SystemExit) as e:
        topix.main(["--from", "2026-09-01", "--to", "2026-09-02"])
    assert e.value.code == 1
    out = capsys.readouterr().out
    assert "403" in out
    assert "secret-key" not in out
    assert len(out.strip().splitlines()) == 1


def test_cli_ingests(monkeypatch, capsys):
    """--from と --to を指定して取り込める"""
    import supabase

    db = FakeSupabase()
    monkeypatch.setenv("SUPABASE_URL", "https://x")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "k")
    monkeypatch.setenv("JQUANTS_API_KEY", "k")
    monkeypatch.setattr(supabase, "create_client", lambda u, k: db)
    monkeypatch.setattr(
        topix,
        "JQuantsClient",
        lambda cfg: make_jq(lambda r: httpx.Response(200, json={"data": [BAR]})),
    )
    topix.main(["--from", "2026-09-01", "--to", "2026-09-02"])
    assert "1 件" in capsys.readouterr().out
    assert ("TOPIX", "2026-09-01") in db.rows
