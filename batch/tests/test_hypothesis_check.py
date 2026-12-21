"""決算後の仮説の自動検証（hypothesis_check）のテスト。Supabase は偽のクライアント。"""

from test_catalyst import FakeSupabase

from jpsc import catalyst
from jpsc.hypothesis_check import hypothesis_check_notifications, hypothesis_check_rows

DATE = "2026-12-10"
CREATED = "2026-11-01T10:00:00+00:00"  # 日本時間 2026-11-01


def fs(d, forecast, code="12340"):
    return {"code": code, "disclosed_date": d, "period_type": "2Q", "forecast_op_income": forecast}


def make_db(status="open", statements=None, op_growth=0.05, created=CREATED, close_now=1100.0):
    return FakeSupabase(
        {
            "stocks": [{"code": "12340", "name": "テスト"}],
            "hypotheses": [
                {
                    "id": "h1",
                    "user_id": "u1",
                    "code": "12340",
                    "status": status,
                    "created_at": created,
                }
            ],
            "financial_statements": statements
            if statements is not None
            else [fs("2026-12-08", 12e8), fs("2026-09-08", 10e8)],
            "metrics_daily": [
                {
                    "code": "12340",
                    "metric_date": "2026-12-09",
                    "op_growth": op_growth,
                    "growth_rate": 0.1,
                },
                {
                    "code": "12340",
                    "metric_date": "2026-12-08",
                    "op_growth": 0.9,
                    "growth_rate": 0.9,
                },
            ],
            "daily_prices": [
                {"code": "12340", "trade_date": "2026-10-30", "close": 1000.0},
                {"code": "12340", "trade_date": "2026-11-02", "close": 5.0},
                {"code": "12340", "trade_date": DATE, "close": close_now},
            ],
            "plans": [],
            "large_holdings": [],
            "edinet_documents": [],
            "metrics_edinet_daily": [],
            "hypothesis_checks": [],
            "notification_rules": [],
            "notifications": [],
        }
    )


def test_順調な例は_on_track_で理由が空():
    """受け入れ条件: op_growth 0.05、予想 10 → 12 億円、株価 1,000 → 1,100 円なら on_track。"""
    db = make_db()
    rows = hypothesis_check_rows(db, "u1", DATE)
    assert len(rows) == 1
    r = rows[0]
    assert (r["verdict"], r["reasons"]) == ("on_track", [])
    assert (r["hypothesis_id"], r["disclosed_date"]) == ("h1", "2026-12-08")
    assert (r["forecast_op_before"], r["forecast_op_now"]) == (10e8, 12e8)
    assert (r["price_start"], r["price_now"]) == (1000.0, 1100.0)


def test_値は開示日以後でいちばん古い指標の行から取る():
    """受け入れ条件: op_growth と sales_growth は開示日以後でいちばん古い metrics_daily の行。"""
    r = hypothesis_check_rows(make_db(), "u1", DATE)[0]
    assert (r["op_growth"], r["sales_growth"]) == (0.9, 0.9)  # 12/08 の行
    db = make_db()
    db.tables["metrics_daily"].pop()  # 12/08 の行が無ければ 12/09 の行
    r = hypothesis_check_rows(db, "u1", DATE)[0]
    assert (r["op_growth"], r["sales_growth"]) == (0.05, 0.1)
    db.tables["metrics_daily"].clear()
    r = hypothesis_check_rows(db, "u1", DATE)[0]
    assert (r["op_growth"], r["sales_growth"]) == (None, None)


def test_営業減益は要注意():
    """受け入れ条件: op_growth が 0 未満なら warning、理由は「営業減益 -12.5%」。"""
    db = make_db(op_growth=-0.125)
    db.tables["metrics_daily"].pop()
    r = hypothesis_check_rows(db, "u1", DATE)[0]
    assert r["verdict"] == "warning"
    assert r["reasons"] == ["営業減益 -12.5%"]


def test_予想の下方修正は要注意():
    """受け入れ条件: forecast_op_now が forecast_op_before より小さければ warning。"""
    db = make_db(statements=[fs("2026-12-08", 8e8), fs("2026-09-08", 10e8)])
    r = hypothesis_check_rows(db, "u1", DATE)[0]
    assert r["verdict"] == "warning"
    assert r["reasons"] == ["会社予想の営業利益を下方修正（10.0 億円 → 8.0 億円）"]


def test_株価が20パーセント以上下がったら要注意():
    """受け入れ条件: price_now が price_start より 20% 以上低ければ warning（ちょうど 20% も含む）。"""
    r = hypothesis_check_rows(make_db(close_now=750.0), "u1", DATE)[0]
    assert r["reasons"] == ["仮説を立ててから株価 -25.0%"]
    assert hypothesis_check_rows(make_db(close_now=800.0), "u1", DATE)[0]["verdict"] == "warning"
    assert hypothesis_check_rows(make_db(close_now=801.0), "u1", DATE)[0]["verdict"] == "on_track"


def test_前の開示が無ければ予想の比較はしない():
    """受け入れ条件: 前の開示が無いとき forecast_op_before は null で、下方修正の判定はしない。"""
    r = hypothesis_check_rows(make_db(statements=[fs("2026-12-08", 8e8)]), "u1", DATE)[0]
    assert r["forecast_op_before"] is None
    assert r["verdict"] == "on_track"


def test_同じ開示日の複数行は先の1行だけ():
    """受け入れ条件: 開示日ごとに 1 行（同じ開示日の複数行は先に並んだ 1 行）。"""
    db = make_db(
        statements=[fs("2026-12-08", 12e8), {**fs("2026-12-08", 1e8), "period_type": "FY"}]
    )
    rows = hypothesis_check_rows(db, "u1", DATE)
    assert len(rows) == 1


def test_開示が対象日の4日前までなら対象で5日前なら対象外():
    """受け入れ条件: 開示日が対象日の 4 日前から対象日まで。"""
    db = make_db(statements=[fs("2026-12-06", 12e8)])
    assert len(hypothesis_check_rows(db, "u1", DATE)) == 1
    db = make_db(statements=[fs("2026-12-05", 12e8)])
    assert hypothesis_check_rows(db, "u1", DATE) == []


def test_openでない仮説と作る前の開示は対象外():
    """受け入れ条件: 状態が open 以外の仮説、仮説を作る前の開示では行も通知も作られない。"""
    for status in ("confirmed", "rejected", "closed"):
        db = make_db(status=status)
        assert hypothesis_check_rows(db, "u1", DATE) == []
        catalyst.run(db, DATE, "")
        assert db.tables["hypothesis_checks"] == [] and db.tables["notifications"] == []
    # 作った日（日本時間）と同じ日の開示も「より後」ではないので対象外。UTC では 12/07 だが日本時間は 12/08
    db = make_db(created="2026-12-07T20:00:00+00:00")
    assert hypothesis_check_rows(db, "u1", DATE) == []
    db = make_db(created="2026-12-07T10:00:00+00:00")
    assert len(hypothesis_check_rows(db, "u1", DATE)) == 1


def test_通知のタイトルと詳細():
    """受け入れ条件: 要注意は理由を「、」でつなぐ。順調は「（順調）」。detail と dedupe_key。"""
    rows = [
        {
            "hypothesis_id": "h1",
            "code": "12340",
            "disclosed_date": "2026-12-08",
            "verdict": "warning",
            "reasons": ["営業減益 -12.5%", "仮説を立ててから株価 -25.0%"],
        },
        {
            "hypothesis_id": "h2",
            "code": "12340",
            "disclosed_date": "2026-12-09",
            "verdict": "on_track",
            "reasons": [],
        },
    ]
    a, b = hypothesis_check_notifications(rows, {"12340": "テスト"})
    assert (a["type"], a["priority"], a["code"]) == ("hypothesis_check", "mid", "12340")
    assert a["title"] == (
        "テスト: 決算後の仮説の検証（要注意: 営業減益 -12.5%、仮説を立ててから株価 -25.0%）"
    )
    assert a["detail"] == {"hypothesis_id": "h1", "verdict": "warning"}
    assert a["dedupe_key"] == "hypothesis_check:h1:2026-12-08"
    assert b["title"] == "テスト: 決算後の仮説の検証（順調）"


def test_run_で記録と通知ができ2回動かしても増えない():
    """受け入れ条件: catalyst.run が行を upsert して通知を足し、2 回動かしても増えない。"""
    db = make_db(op_growth=-0.125)
    db.tables["metrics_daily"].pop()
    assert catalyst.run(db, DATE, "") == 0
    catalyst.run(db, DATE, "")
    assert len(db.tables["hypothesis_checks"]) == 1
    saved = [n for n in db.tables["notifications"] if n["type"] == "hypothesis_check"]
    assert len(saved) == 1
    assert saved[0]["title"] == "テスト: 決算後の仮説の検証（要注意: 営業減益 -12.5%）"


def test_通知設定でオフにすると通知は止まるが記録は残る():
    """通知設定の hypothesis_check を無効にすると通知は作られない。"""
    db = make_db()
    db.tables["notification_rules"].append(
        {"user_id": "u1", "type": "hypothesis_check", "enabled": False, "priority": "mid"}
    )
    catalyst.run(db, DATE, "")
    assert len(db.tables["hypothesis_checks"]) == 1
    assert [n for n in db.tables["notifications"] if n["type"] == "hypothesis_check"] == []
