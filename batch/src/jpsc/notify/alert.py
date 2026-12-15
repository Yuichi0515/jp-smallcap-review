"""ワークフローの失敗を、登録済みのすべての端末に FCM で知らせる。

失敗の通知のせいで元の失敗が分かりにくくならないよう、常に終了コード 0 で終える。
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from typing import Any

import httpx

from jpsc.notify.send import FCM_URL, SKIP_MESSAGE, get_access_token, send_push

TITLE = "日次処理が失敗しました"


def build_pushes(workflow: str, devices: list[Any]) -> list[dict[str, Any]]:
    """端末ごとに 1 通ずつ送る内容を作る。端末が 0 台なら空。URL は本文に入れない。"""
    body = f"{workflow} が失敗しました。前日のデータを表示しています"
    return [
        {"fcm_token": d["fcm_token"], "title": TITLE, "body": body}
        for d in devices
        if d.get("fcm_token")
    ]


def run(
    supabase: Any,
    workflow: str,
    run_url: str,
    service_account_json: str,
    client: httpx.Client | None = None,
    token_getter: Any = get_access_token,
) -> int:
    """失敗の通知を送る。送信に失敗しても 0 を返す。"""
    if not service_account_json.strip():
        print(SKIP_MESSAGE)
        return 0
    try:
        service_account = json.loads(service_account_json)
        project_id = service_account["project_id"]
        devices = supabase.table("devices").select("id,fcm_token").execute().data or []
        pushes = build_pushes(workflow, devices)
        if not pushes:
            print("登録された端末がないため、送信を飛ばしました")
            return 0
        access_token = token_getter(service_account)
    except Exception as e:  # noqa: BLE001 鍵の内容を出さないため型名だけ
        print(f"失敗の通知を準備できませんでした: {type(e).__name__}", file=sys.stderr)
        return 0

    print(f"失敗した実行: {run_url}")
    url = FCM_URL.format(project_id=project_id)
    own_client = client is None
    http = client or httpx.Client(timeout=30)
    sent = 0
    try:
        for push in pushes:
            try:
                status = send_push(
                    http,
                    url,
                    access_token,
                    push["fcm_token"],
                    {"title": push["title"], "body": push["body"]},
                )
            except httpx.HTTPError as e:
                print(f"送信に失敗しました: {type(e).__name__}", file=sys.stderr)
                continue
            if status >= 400:
                print(f"送信に失敗しました: HTTP {status}", file=sys.stderr)
                continue
            sent += 1
    finally:
        if own_client:
            http.close()
    print(f"失敗の通知を {sent} 通送りました")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="ワークフローの失敗をスマホに通知する")
    parser.add_argument("--workflow", required=True, help="失敗したワークフローの名前")
    parser.add_argument("--run-url", default="", help="失敗した実行の URL（ログにだけ出す）")
    args = parser.parse_args(argv)

    service_account_json = os.environ.get("FIREBASE_SERVICE_ACCOUNT", "")
    if not service_account_json.strip():
        print(SKIP_MESSAGE)
        return 0
    try:
        from supabase import create_client

        from jpsc.config import Config

        cfg = Config.from_env()
        supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    except Exception as e:  # noqa: BLE001
        print(f"Supabase に接続できませんでした: {type(e).__name__}", file=sys.stderr)
        return 0
    return run(supabase, args.workflow, args.run_url, service_account_json)


if __name__ == "__main__":
    sys.exit(main())
