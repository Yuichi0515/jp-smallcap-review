"""J-Quants API V2 の共通クライアント（認証、ページング、回数制限）。"""

from __future__ import annotations

import os
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx

BASE_URL = "https://api.jquants.com/v2"
# プランごとの、呼び出し間隔の下限（秒）。Free は 1 分 5 回、Light は 1 分 60 回
MIN_INTERVAL_SECONDS = {"free": 12.0, "light": 1.0}
MAX_ATTEMPTS = 3
DEFAULT_RETRY_WAIT_SECONDS = 60.0
# エラー応答の本文を例外に入れるときの最大文字数
MAX_ERROR_BODY_CHARS = 500


class JQuantsConfigError(RuntimeError):
    """J-Quants の設定が不正なときに投げる。"""


class JQuantsRateLimitError(RuntimeError):
    """429 が続いて、再送をあきらめたときに投げる。"""


class JQuantsHTTPError(RuntimeError):
    """429 以外の HTTP エラー。ステータス、パス、本文の先頭を含める。"""


@dataclass(frozen=True)
class JQuantsConfig:
    api_key: str
    plan: str = "free"

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> JQuantsConfig:
        source = os.environ if env is None else env
        if not source.get("JQUANTS_API_KEY"):
            # 変数名だけを出し、値は出さない
            raise JQuantsConfigError("未設定の環境変数: JQUANTS_API_KEY")
        plan = source.get("JQUANTS_PLAN") or "free"
        if plan not in MIN_INTERVAL_SECONDS:
            raise JQuantsConfigError("JQUANTS_PLAN は free か light を指定してください")
        return cls(api_key=source["JQUANTS_API_KEY"], plan=plan)


class JQuantsClient:
    def __init__(
        self,
        config: JQuantsConfig,
        http: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        retry_wait: float = DEFAULT_RETRY_WAIT_SECONDS,
    ) -> None:
        self._config = config
        self._http = http or httpx.Client(timeout=30)
        self._sleep = sleep
        self._clock = clock
        self._retry_wait = retry_wait
        self._interval = MIN_INTERVAL_SECONDS[config.plan]
        self._last_call: float | None = None

    def _throttle(self) -> None:
        if self._last_call is not None:
            wait = self._interval - (self._clock() - self._last_call)
            if wait > 0:
                self._sleep(wait)
        self._last_call = self._clock()

    def _http_error(self, path: str, res: httpx.Response) -> JQuantsHTTPError:
        # 本文は JSON として読まず、文字列のまま使う（HTML でも二重に失敗しない）。
        # 本文に鍵が含まれていても出さない
        text = res.text.replace(self._config.api_key, "***")[:MAX_ERROR_BODY_CHARS]
        return JQuantsHTTPError(f"HTTP {res.status_code}: {path} 本文: {text}")

    def _get_once(self, path: str, params: dict[str, str]) -> dict[str, Any]:
        for attempt in range(1, MAX_ATTEMPTS + 1):
            self._throttle()
            res = self._http.get(
                BASE_URL + path, params=params, headers={"x-api-key": self._config.api_key}
            )
            if res.status_code != 429:
                if res.is_error:
                    raise self._http_error(path, res)
                return res.json()
            if attempt < MAX_ATTEMPTS:
                self._sleep(self._retry_wait)
        raise JQuantsRateLimitError(f"HTTP 429 が {MAX_ATTEMPTS} 回続きました: {path}")

    def get(self, path: str, params: dict[str, str] | None = None) -> list[dict[str, Any]]:
        """GET して、ページをたどりながら data を連結して返す。"""
        query = dict(params or {})
        rows: list[dict[str, Any]] = []
        while True:
            body = self._get_once(path, query)
            rows.extend(body.get("data", []))
            key = body.get("pagination_key")
            if not key:
                return rows
            query["pagination_key"] = key
