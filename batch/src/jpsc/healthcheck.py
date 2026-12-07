"""Supabase への接続確認。`python -m jpsc.healthcheck` で実行する。"""

from __future__ import annotations

import sys

from supabase import create_client

from jpsc.config import Config, MissingConfigError


def main() -> int:
    try:
        config = Config.from_env()
    except MissingConfigError as e:
        print(f"設定エラー: {e}", file=sys.stderr)
        return 2

    client = create_client(config.supabase_url, config.supabase_service_role_key)
    # screening_conditions は M0 のマイグレーションで作られる
    client.table("screening_conditions").select("id").limit(1).execute()
    print("OK: Supabase に接続できました")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
