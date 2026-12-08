import httpx
import pytest

from jpsc.jquants import (
    JQuantsClient,
    JQuantsConfig,
    JQuantsConfigError,
    JQuantsRateLimitError,
)


def make(handler, plan="light", sleeps=None):
    sleeps = [] if sleeps is None else sleeps
    http = httpx.Client(transport=httpx.MockTransport(handler))
    return JQuantsClient(
        JQuantsConfig("SECRET", plan), http=http, sleep=sleeps.append, retry_wait=0
    )


def test_missing_api_key_reports_name_only():
    """JQUANTS_API_KEY 未設定は変数名だけのエラー"""
    with pytest.raises(JQuantsConfigError) as e:
        JQuantsConfig.from_env({"JQUANTS_PLAN": "light"})
    assert "JQUANTS_API_KEY" in str(e.value)
    assert "light" not in str(e.value)


def test_plan_defaults_and_validation():
    """JQUANTS_PLAN は未設定で free、light は light、他はエラー"""
    assert JQuantsConfig.from_env({"JQUANTS_API_KEY": "k"}).plan == "free"
    assert JQuantsConfig.from_env({"JQUANTS_API_KEY": "k", "JQUANTS_PLAN": "light"}).plan == "light"
    with pytest.raises(JQuantsConfigError):
        JQuantsConfig.from_env({"JQUANTS_API_KEY": "k", "JQUANTS_PLAN": "premium"})


def test_get_uses_base_url_and_api_key_header():
    """v2 に x-api-key を付けて GET する"""
    seen = []

    def handler(req):
        seen.append(req)
        return httpx.Response(200, json={"data": [{"a": 1}]})

    assert make(handler).get("/equities/master", {"date": "2026-09-01"}) == [{"a": 1}]
    assert str(seen[0].url) == "https://api.jquants.com/v2/equities/master?date=2026-09-01"
    assert seen[0].headers["x-api-key"] == "SECRET"


def test_pagination_concatenates_pages():
    """pagination_key で再送し、data を連結、無くなったら止まる"""
    keys = []

    def handler(req):
        keys.append(req.url.params.get("pagination_key"))
        if keys[-1] is None:
            return httpx.Response(200, json={"data": [1], "pagination_key": "p2"})
        return httpx.Response(200, json={"data": [2]})

    assert make(handler).get("/x", {"code": "1"}) == [1, 2]
    assert keys == [None, "p2"]


def test_retries_on_429_then_succeeds():
    """429 は待って再送する"""
    codes = iter([429, 429, 200])

    def handler(req):
        return httpx.Response(next(codes), json={"data": [1]})

    assert make(handler).get("/x") == [1]


def test_three_429_in_a_row_raises():
    """3 回続けて 429 なら例外"""
    n = []

    def handler(req):
        n.append(1)
        return httpx.Response(429)

    with pytest.raises(JQuantsRateLimitError):
        make(handler).get("/x")
    assert len(n) == 3


@pytest.mark.parametrize(("plan", "interval"), [("free", 12), ("light", 1)])
def test_calls_are_spaced_by_plan(plan, interval):
    """連続呼び出しの間隔は Free 12 秒以上、Light 1 秒以上"""
    now = [100.0]
    sleeps = []

    def sleep(s):
        sleeps.append(s)
        now[0] += s

    http = httpx.Client(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"data": []}))
    )
    jq = JQuantsClient(
        JQuantsConfig("k", plan), http=http, sleep=sleep, clock=lambda: now[0], retry_wait=0
    )
    jq.get("/x")
    assert sleeps == []
    jq.get("/x")
    assert sleeps == [interval]
