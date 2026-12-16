"""EDINET API v2 の共通クライアント（認証、回数制限、キーの伏せ字）。"""

from __future__ import annotations

import os
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx

BASE_URL = "https://api.edinet-fsa.go.jp/api/v2"
MIN_INTERVAL_SECONDS = 1.0
MAX_ATTEMPTS = 3
DEFAULT_RETRY_WAIT_SECONDS = 60.0
# エラー応答の本文を例外に入れるときの最大文字数
MAX_ERROR_BODY_CHARS = 500


class EdinetConfigError(RuntimeError):
    """EDINET の設定が不正なときに投げる。"""


class EdinetRateLimitError(RuntimeError):
    """429 が続いて、再送をあきらめたときに投げる。"""


class EdinetHTTPError(RuntimeError):
    """429 以外の HTTP エラーや、本文のエラー。ステータス、パス、本文の先頭を含める。"""


@dataclass(frozen=True)
class EdinetConfig:
    api_key: str

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> EdinetConfig:
        source = os.environ if env is None else env
        if not source.get("EDINET_API_KEY"):
            # 変数名だけを出し、値は出さない
            raise EdinetConfigError("未設定の環境変数: EDINET_API_KEY")
        return cls(api_key=source["EDINET_API_KEY"])


class EdinetClient:
    def __init__(
        self,
        config: EdinetConfig,
        http: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        retry_wait: float = DEFAULT_RETRY_WAIT_SECONDS,
    ) -> None:
        self._config = config
        self._http = http or httpx.Client(timeout=60)
        self._sleep = sleep
        self._clock = clock
        self._retry_wait = retry_wait
        self._last_call: float | None = None

    def _mask(self, text: str) -> str:
        return text.replace(self._config.api_key, "***")

    def _throttle(self) -> None:
        if self._last_call is not None:
            wait = MIN_INTERVAL_SECONDS - (self._clock() - self._last_call)
            if wait > 0:
                self._sleep(wait)
        self._last_call = self._clock()

    def _http_error(self, path: str, res: httpx.Response) -> EdinetHTTPError:
        text = self._mask(res.text)[:MAX_ERROR_BODY_CHARS]
        return EdinetHTTPError(f"HTTP {res.status_code}: {path} 本文: {text}")

    def _get(self, path: str, params: dict[str, str]) -> httpx.Response:
        query = {**params, "Subscription-Key": self._config.api_key}
        for attempt in range(1, MAX_ATTEMPTS + 1):
            self._throttle()
            try:
                res = self._http.get(BASE_URL + path, params=query)
            except httpx.HTTPError as e:
                # 例外の文言に URL（キー入り）が含まれうるので伏せる
                raise EdinetHTTPError(f"通信エラー: {path} {self._mask(str(e))}") from None
            if res.status_code != 429:
                if res.is_error:
                    raise self._http_error(path, res)
                return res
            if attempt < MAX_ATTEMPTS:
                self._sleep(self._retry_wait)
        raise EdinetRateLimitError(f"HTTP 429 が {MAX_ATTEMPTS} 回続きました: {path}")

    def list_documents(self, date: str) -> list[dict[str, Any]]:
        """指定日（YYYY-MM-DD）の書類一覧の results を返す。"""
        path = "/documents.json"
        res = self._get(path, {"date": date, "type": "2"})
        body = res.json()
        status = str(body.get("metadata", {}).get("status"))
        if status != "200":
            text = self._mask(res.text)[:MAX_ERROR_BODY_CHARS]
            raise EdinetHTTPError(f"HTTP {status}: {path} 本文: {text}")
        return body.get("results", [])

    def download_csv(self, doc_id: str) -> bytes:
        """書類の CSV（XBRL を CSV にしたもの）の ZIP をそのまま返す。"""
        return self._get(f"/documents/{doc_id}", {"type": "5"}).content
