"""未送信の通知を FCM（HTTP v1）でスマホに送る。高は 1 件ずつ、中と低は 1 通にまとめる。"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
from typing import Any

import httpx

from jpsc.daily import default_date

SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
FCM_URL = "https://fcm.googleapis.com/v1/projects/{project_id}/messages:send"
SKIP_MESSAGE = "Firebase の鍵が無いため送信を飛ばしました"
PRIORITY_ORDER = {"mid": 0, "low": 1}


def bundle(
    date: str, devices: list[Any] | int, notifications: list[dict[str, Any]]
) -> dict[str, list[Any]]:
    """送る内容をまとめる。pushes は端末ごとに送る通知、mark_sent は送信済みにする dedupe_key。

    その日（notify_date）の未送信だけが対象。端末が 0 台なら何も送らない。
    """
    count = devices if isinstance(devices, int) else len(devices)
    if count == 0:
        return {"pushes": [], "mark_sent": []}
    targets = [n for n in notifications if n.get("notify_date") == date and not n.get("sent")]
    high = [n for n in targets if n["priority"] == "high"]
    rest = sorted(
        (n for n in targets if n["priority"] != "high"),
        key=lambda n: PRIORITY_ORDER.get(n["priority"], 1),
    )
    pushes = [{"title": n["title"], "body": n.get("body")} for n in high]
    if len(rest) == 1:
        pushes.append({"title": rest[0]["title"], "body": rest[0].get("body")})
    elif rest:
        pushes.append(
            {"title": f"ほかの通知 {len(rest)} 件", "body": "\n".join(n["title"] for n in rest)}
        )
    return {"pushes": pushes, "mark_sent": sorted(n["dedupe_key"] for n in targets)}


# まとめずに 1 通で送る依頼の通知と、押したときに開く画面
REQUEST_SCREENS = {"review_due": "reviews", "proposal_due": "proposals"}


def plan_pushes(date: str, devices: list[Any], rows: list[dict[str, Any]]) -> dict[str, list[Any]]:
    """振り返りと改善提案の依頼は 1 通ずつ送り、押すと画面が開く印（data）を付ける。"""
    requests = [n for n in rows if n.get("type") in REQUEST_SCREENS]
    plan = bundle(date, devices, [n for n in rows if n.get("type") not in REQUEST_SCREENS])
    for request in requests:
        one = bundle(date, devices, [request])
        data = {"open": REQUEST_SCREENS[request["type"]]}
        plan["pushes"] += [{**p, "data": data} for p in one["pushes"]]
        plan["mark_sent"] += one["mark_sent"]
    return plan


def get_access_token(service_account: dict[str, Any]) -> str:
    """サービスアカウントから FCM 用のアクセストークンを取る。"""
    from google.auth.transport.requests import Request
    from google.oauth2 import service_account as sa

    creds = sa.Credentials.from_service_account_info(service_account, scopes=[SCOPE])
    creds.refresh(Request())
    return creds.token


def send_push(
    client: httpx.Client, url: str, token: str, fcm_token: str, push: dict[str, Any]
) -> int:
    """1 端末に 1 通送り、HTTP ステータスを返す。"""
    notification = {"title": push["title"], "body": push.get("body") or ""}
    message: dict[str, Any] = {"token": fcm_token, "notification": notification}
    if push.get("data"):
        message["data"] = push["data"]
    res = client.post(
        url,
        headers={"Authorization": f"Bearer {token}"},
        json={"message": message},
    )
    return res.status_code


def run(
    supabase: Any,
    date: str,
    service_account_json: str,
    client: httpx.Client | None = None,
    token_getter: Any = get_access_token,
    now: dt.datetime | None = None,
) -> int:
    """その日の未送信の通知を送る。終了コードを返す。"""
    if not service_account_json.strip():
        print(SKIP_MESSAGE)
        return 0
    try:
        service_account = json.loads(service_account_json)
        project_id = service_account["project_id"]
    except (ValueError, KeyError, TypeError) as e:
        print(f"FIREBASE_SERVICE_ACCOUNT を読めませんでした: {type(e).__name__}", file=sys.stderr)
        return 1

    devices = supabase.table("devices").select("id,fcm_token").execute().data or []
    rows = (
        supabase.table("notifications")
        .select("id,type,dedupe_key,priority,title,body,notify_date,sent_at")
        .eq("notify_date", date)
        .execute()
        .data
        or []
    )
    notifications = [{**r, "sent": r.get("sent_at") is not None} for r in rows]
    plan = plan_pushes(date, devices, notifications)
    if not plan["pushes"]:
        print("送る通知はありません")
        return 0

    try:
        access_token = token_getter(service_account)
    except Exception as e:  # noqa: BLE001 鍵の内容を出さないため型名だけ
        print(f"アクセストークンを取れませんでした: {type(e).__name__}", file=sys.stderr)
        return 1

    url = FCM_URL.format(project_id=project_id)
    own_client = client is None
    http = client or httpx.Client(timeout=30)
    sent_any = False
    failed = False
    try:
        for device in devices:
            for push in plan["pushes"]:
                try:
                    status = send_push(http, url, access_token, device["fcm_token"], push)
                except httpx.HTTPError as e:
                    print(f"送信に失敗しました: {type(e).__name__}", file=sys.stderr)
                    failed = True
                    break
                if status == 404:
                    supabase.table("devices").delete().eq("id", device["id"]).execute()
                    print("登録が切れた端末を削除しました")
                    break
                if status >= 400:
                    print(f"送信に失敗しました: HTTP {status}", file=sys.stderr)
                    failed = True
                    break
                sent_any = True
    finally:
        if own_client:
            http.close()

    if sent_any:
        sent_at = (now or dt.datetime.now(dt.UTC)).isoformat()
        (
            supabase.table("notifications")
            .update({"sent_at": sent_at})
            .in_("dedupe_key", plan["mark_sent"])
            .eq("notify_date", date)
            .execute()
        )
        print(f"通知 {len(plan['mark_sent'])} 件を送りました")
    return 1 if failed else 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="未送信の通知を FCM で送る")
    parser.add_argument("--date", help="対象日（YYYY-MM-DD）。省くと日次バッチと同じ日")
    args = parser.parse_args(argv)
    date = args.date or default_date(os.environ.get("JQUANTS_PLAN") or "free")
    dt.date.fromisoformat(date)

    service_account_json = os.environ.get("FIREBASE_SERVICE_ACCOUNT", "")
    if not service_account_json.strip():
        print(SKIP_MESSAGE)
        return 0

    from supabase import create_client

    from jpsc.config import Config

    cfg = Config.from_env()
    supabase = create_client(cfg.supabase_url, cfg.supabase_service_role_key)
    return run(supabase, date, service_account_json)


if __name__ == "__main__":
    sys.exit(main())
