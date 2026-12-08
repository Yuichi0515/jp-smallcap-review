"""PR の守りのチェック（保護ファイルと差分の上限）。

guard.yml から main の版で実行する（PR 側の版は実行しない）。
違反があっても、オーナーが最新のコミットを承認（Approve）していれば通す。

使い方: python scripts/guard/check_pr.py <config.json> <owner/repo> <PR 番号>
環境変数 GITHUB_TOKEN が必要。標準ライブラリだけで動く。
"""

from __future__ import annotations

import json
import os
import sys
import urllib.request


def _under(path: str, prefixes: list[str]) -> bool:
    return any(path == p or path.startswith(p) for p in prefixes)


def find_violations(files: list[dict], config: dict) -> list[str]:
    """PR の変更ファイル一覧から違反の説明を返す。違反がなければ空。"""
    violations: list[str] = []
    protected = config.get("protected_paths", [])
    append_only = config.get("append_only_paths", [])
    excluded = config.get("size_excluded_paths", [])

    changed_lines = 0
    for f in files:
        names = [f["filename"]]
        if f.get("previous_filename"):
            names.append(f["previous_filename"])
        for name in names:
            if _under(name, protected):
                violations.append(f"保護ファイルの変更: {name}")
            elif _under(name, append_only) and f.get("status") != "added":
                violations.append(f"既存テストの変更・削除: {name}")
        if not _under(f["filename"], excluded):
            changed_lines += f.get("additions", 0) + f.get("deletions", 0)

    limit = config.get("max_changed_lines", 400)
    if changed_lines > limit:
        violations.append(f"差分が上限を超えています: {changed_lines} 行（上限 {limit} 行）")
    return sorted(set(violations))


def owner_approved(reviews: list[dict], owner: str, head_sha: str) -> bool:
    """オーナーの最新のレビューが、今の先頭コミットへの承認かどうか。"""
    mine = [r for r in reviews if (r.get("user") or {}).get("login", "").lower() == owner.lower()]
    mine = [r for r in mine if r.get("state") in ("APPROVED", "CHANGES_REQUESTED", "DISMISSED")]
    if not mine:
        return False
    last = mine[-1]
    return last["state"] == "APPROVED" and last.get("commit_id") == head_sha


def owner_labeled(events: list[dict], owner: str, label: str, since: str) -> bool:
    """オーナーが、`since`（先頭コミットが最初に見えた時刻）より後にラベルを付けて、まだ付いているか。

    PR の作成者がオーナー本人のときは GitHub の承認（Approve）ができないため、
    ラベルでの承認も受け付ける。ラベルが外されていれば無効。時刻は ISO 8601（UTC）の文字列比較。
    """
    state = None
    for e in events:
        if (e.get("label") or {}).get("name") != label:
            continue
        if (
            e.get("event") == "labeled"
            and (e.get("actor") or {}).get("login", "").lower() == owner.lower()
        ):
            state = e["created_at"] if e["created_at"] > since else None
        elif e.get("event") == "unlabeled":
            state = None
    return state is not None


API = "https://api.github.com/"


def _request(url: str, token: str):
    if not url.startswith(API):  # GitHub の API 以外には接続しない
        raise ValueError(f"想定外の URL: {url}")
    req = urllib.request.Request(
        url, headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}
    )
    with urllib.request.urlopen(req) as res:  # nosec B310 -- 上で https の API に限定済み
        return json.load(res)


def _get_all(url: str, token: str) -> list[dict]:
    items: list[dict] = []
    page = 1
    while True:
        sep = "&" if "?" in url else "?"
        batch = _request(f"{url}{sep}per_page=100&page={page}", token)
        items.extend(batch)
        if len(batch) < 100:
            return items
        page += 1


def main(argv: list[str]) -> int:
    config_path, repo, number = argv[1], argv[2], argv[3]
    token = os.environ["GITHUB_TOKEN"]
    with open(config_path, encoding="utf-8") as fh:
        config = json.load(fh)

    api = f"{API}repos/{repo}/pulls/{number}"
    pr = _request(api, token)
    files = _get_all(f"{api}/files", token)
    violations = find_violations(files, config)

    if not violations:
        print("OK: 保護ファイルの変更なし、差分は上限内です。")
        return 0

    print("次の項目に当たりました:")
    for v in violations:
        print(f"  - {v}")

    reviews = _get_all(f"{api}/reviews", token)
    if owner_approved(reviews, config["owner"], pr["head"]["sha"]):
        print(f"{config['owner']} さんが最新のコミットを承認済みのため、通します。")
        return 0

    sha = pr["head"]["sha"]
    runs = _request(f"{API}repos/{repo}/actions/runs?head_sha={sha}&per_page=100", token)
    times = [r["created_at"] for r in runs.get("workflow_runs", [])]
    approve_label = config.get("approve_label", "human-approved")
    if times and owner_labeled(
        _get_all(f"{API}repos/{repo}/issues/{number}/events", token),
        config["owner"],
        approve_label,
        min(times),
    ):
        print(f"{config['owner']} さんがラベル「{approve_label}」で承認済みのため、通します。")
        return 0

    print(
        f"{config['owner']} さんの承認が必要です。PR の作成者がオーナー本人のときは、"
        f"ラベル「{approve_label}」を付けてください（最新のコミットより後に付けたものだけが有効）。"
        "承認後にこのチェックが自動で再実行されます。"
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
