import httpx
import pytest

from jpsc.edinet import (
    EdinetClient,
    EdinetConfig,
    EdinetConfigError,
    EdinetHTTPError,
    EdinetRateLimitError,
)

KEY = "SECRETKEY"


def make(handler, sleeps=None, clock=None):
    sleeps = [] if sleeps is None else sleeps
    http = httpx.Client(transport=httpx.MockTransport(handler))
    kwargs = {"clock": clock} if clock else {}
    return EdinetClient(EdinetConfig(KEY), http=http, sleep=sleeps.append, **kwargs)


def ok_list(request):
    return httpx.Response(200, json={"metadata": {"status": "200"}, "results": [{"docID": "S1"}]})


def step_clock():
    """呼び出すたびに 100 秒進む時計（間隔の sleep を起こさない）"""
    return iter(range(0, 100000, 100)).__next__


def test_missing_api_key():
    """EDINET_API_KEY が未設定のとき、from_env は例外になり、メッセージに変数名が含まれる"""
    with pytest.raises(EdinetConfigError) as e:
        EdinetConfig.from_env({})
    assert "EDINET_API_KEY" in str(e.value)


def test_list_documents_sends_params():
    """list_documents は date、type=2、Subscription-Key を付けて送り、results を返す"""
    seen = []

    def handler(request):
        seen.append(request)
        return ok_list(request)

    rows = make(handler).list_documents("2026-12-15")
    assert rows == [{"docID": "S1"}]
    req = seen[0]
    assert req.url.path.endswith("/api/v2/documents.json")
    assert req.url.params["date"] == "2026-12-15"
    assert req.url.params["type"] == "2"
    assert req.url.params["Subscription-Key"] == KEY


def test_list_documents_metadata_status_error():
    """metadata.status が 404 のとき例外になる"""

    def handler(request):
        return httpx.Response(200, json={"metadata": {"status": "404", "message": "x"}})

    with pytest.raises(EdinetHTTPError):
        make(handler).list_documents("2026-12-15")


def test_retry_429_then_success():
    """429 が 2 回続いてから 200 のとき、60 秒の sleep が 2 回で結果が返る"""
    calls = []

    def handler(request):
        calls.append(1)
        if len(calls) <= 2:
            return httpx.Response(429)
        return ok_list(request)

    sleeps = []
    rows = make(handler, sleeps, step_clock()).list_documents("2026-12-15")
    assert rows == [{"docID": "S1"}]
    assert sleeps == [60.0, 60.0]


def test_429_three_times_raises():
    """429 が 3 回続くと例外になる"""
    with pytest.raises(EdinetRateLimitError):
        make(lambda r: httpx.Response(429), [], step_clock()).list_documents("2026-12-15")


def test_http_error_masks_key():
    """500 で本文にキーが含まれるとき、例外に HTTP 500 が含まれ、キーは含まれない"""

    def handler(request):
        return httpx.Response(500, text=f"boom {KEY} {request.url}")

    with pytest.raises(EdinetHTTPError) as e:
        make(handler).list_documents("2026-12-15")
    assert "HTTP 500" in str(e.value)
    assert KEY not in str(e.value)
    assert "***" in str(e.value)


def test_throttle_sleeps_remaining():
    """2 回続けて呼ぶとき、1 秒たっていなければ残りの時間だけ sleep する"""
    times = iter([10.0, 10.3, 10.3])
    sleeps = []
    client = make(ok_list, sleeps, lambda: next(times))
    client.list_documents("2026-12-15")
    client.list_documents("2026-12-15")
    assert sleeps == [pytest.approx(0.7)]


def test_download_csv():
    """download_csv は documents/<id> に type=5 を付けて送り、本文のバイト列を返す"""
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, content=b"PK\x03\x04data")

    assert make(handler).download_csv("S100ABCD") == b"PK\x03\x04data"
    assert seen[0].url.path.endswith("/api/v2/documents/S100ABCD")
    assert seen[0].url.params["type"] == "5"
    assert seen[0].url.params["Subscription-Key"] == KEY
