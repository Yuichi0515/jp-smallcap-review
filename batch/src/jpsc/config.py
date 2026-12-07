"""環境変数からの設定読み込み。値はログに出さない。"""

from __future__ import annotations

import os
from dataclasses import dataclass


class MissingConfigError(RuntimeError):
    """必須の環境変数が未設定のときに投げる。"""


@dataclass(frozen=True)
class Config:
    supabase_url: str
    supabase_service_role_key: str

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> Config:
        source = os.environ if env is None else env
        missing = [
            name for name in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY") if not source.get(name)
        ]
        if missing:
            # 変数名だけを出し、値は出さない
            raise MissingConfigError("未設定の環境変数: " + ", ".join(missing))
        return cls(
            supabase_url=source["SUPABASE_URL"],
            supabase_service_role_key=source["SUPABASE_SERVICE_ROLE_KEY"],
        )
