import httpx

from jpsc.ingest import stocks
from jpsc.jquants import JQuantsClient, JQuantsConfig


class FakeSupabase:
    def __init__(self):
        self.table_rows = {}
        self.calls = []

    def table(self, name):
        assert name == "stocks"
        return self

    def upsert(self, rows, on_conflict):
        self.calls.append(on_conflict)
        for r in rows:
            self.table_rows[r["code"]] = r
        return self

    def execute(self):
        return None


def jq_returning(items):
    http = httpx.Client(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"data": items}))
    )
    return JQuantsClient(JQuantsConfig("k", "light"), http=http, sleep=lambda s: None)


ITEM = {"Code": "13010", "CoName": "極洋", "MktNm": "プライム", "S33Nm": "水産・農林業"}


def test_master_is_upserted_into_stocks():
    """/equities/master の応答が stocks の行として upsert される"""
    db = FakeSupabase()
    assert stocks.ingest_stocks(jq_returning([ITEM]), db, "2026-09-01") == 1
    row = db.table_rows["13010"]
    assert (row["name"], row["market"], row["sector"]) == ("極洋", "プライム", "水産・農林業")
    assert db.calls == ["code"]


def test_ingesting_twice_keeps_one_row_with_new_values():
    """2 回取り込んでも 1 行で、新しい値に更新される"""
    db = FakeSupabase()
    stocks.ingest_stocks(jq_returning([ITEM]), db)
    renamed = dict(ITEM, CoName="新極洋")
    stocks.ingest_stocks(jq_returning([renamed]), db)
    assert len(db.table_rows) == 1
    assert db.table_rows["13010"]["name"] == "新極洋"


def test_cli_prints_count(monkeypatch, capsys):
    """--date を指定して実行すると件数を表示する"""
    import supabase

    monkeypatch.setenv("SUPABASE_URL", "https://x")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "k")
    monkeypatch.setenv("JQUANTS_API_KEY", "k")
    monkeypatch.setattr(supabase, "create_client", lambda u, k: FakeSupabase())
    monkeypatch.setattr(stocks, "JQuantsClient", lambda cfg: jq_returning([ITEM]))
    stocks.main(["--date", "2026-09-01"])
    assert "1 件" in capsys.readouterr().out
