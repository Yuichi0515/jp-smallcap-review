"""check_pr.py のテスト。`python -m pytest scripts/guard` で実行する。"""

from check_pr import find_violations, owner_approved, owner_labeled

CONFIG = {
    "max_changed_lines": 10,
    "protected_paths": [".github/", "batch/tests/expected/"],
    "append_only_paths": ["supabase/tests/"],
    "size_excluded_paths": ["docs/dev-log/"],
}


def f(name, status="modified", add=1, delete=0, prev=None):
    d = {"filename": name, "status": status, "additions": add, "deletions": delete}
    if prev:
        d["previous_filename"] = prev
    return d


def test_ok_when_normal_change():
    assert find_violations([f("batch/src/a.py", add=5)], CONFIG) == []


def test_protected_change_is_reported():
    v = find_violations([f(".github/workflows/ci.yml")], CONFIG)
    assert v == ["保護ファイルの変更: .github/workflows/ci.yml"]


def test_rename_out_of_protected_is_reported():
    v = find_violations([f("batch/x.json", "renamed", prev="batch/tests/expected/x.json")], CONFIG)
    assert v == ["保護ファイルの変更: batch/tests/expected/x.json"]


def test_append_only_allows_new_file():
    assert find_violations([f("supabase/tests/rls/new.sql", "added")], CONFIG) == []


def test_append_only_blocks_modify_and_delete():
    v = find_violations(
        [f("supabase/tests/rls/a.sql"), f("supabase/tests/rls/b.sql", "removed")], CONFIG
    )
    assert len(v) == 2


def test_size_limit_excludes_dev_log():
    assert find_violations([f("docs/dev-log/x.md", "added", add=500)], CONFIG) == []
    v = find_violations([f("batch/src/a.py", add=8, delete=3)], CONFIG)
    assert v == ["差分が上限を超えています: 11 行（上限 10 行）"]


def test_owner_approval_must_match_head():
    reviews = [{"user": {"login": "Yuichi0515"}, "state": "APPROVED", "commit_id": "old"}]
    assert not owner_approved(reviews, "yuichi0515", "new")
    reviews.append({"user": {"login": "Yuichi0515"}, "state": "APPROVED", "commit_id": "new"})
    assert owner_approved(reviews, "yuichi0515", "new")


def test_comment_review_does_not_cancel_approval():
    reviews = [
        {"user": {"login": "Yuichi0515"}, "state": "APPROVED", "commit_id": "h"},
        {"user": {"login": "Yuichi0515"}, "state": "COMMENTED", "commit_id": "h"},
    ]
    assert owner_approved(reviews, "Yuichi0515", "h")


def test_other_user_approval_is_ignored():
    reviews = [{"user": {"login": "claude[bot]"}, "state": "APPROVED", "commit_id": "h"}]
    assert not owner_approved(reviews, "Yuichi0515", "h")


def ev(event, who, at, name="human-approved"):
    return {"event": event, "actor": {"login": who}, "created_at": at, "label": {"name": name}}


def test_label_after_head_is_accepted():
    events = [ev("labeled", "Yuichi0515", "2026-12-08T10:00:00Z")]
    assert owner_labeled(events, "yuichi0515", "human-approved", "2026-12-08T09:00:00Z")


def test_label_before_head_is_ignored():
    events = [ev("labeled", "Yuichi0515", "2026-12-08T08:00:00Z")]
    assert not owner_labeled(events, "Yuichi0515", "human-approved", "2026-12-08T09:00:00Z")


def test_label_by_someone_else_is_ignored():
    events = [ev("labeled", "claude[bot]", "2026-12-08T10:00:00Z")]
    assert not owner_labeled(events, "Yuichi0515", "human-approved", "2026-12-08T09:00:00Z")


def test_removed_label_is_invalid():
    events = [
        ev("labeled", "Yuichi0515", "2026-12-08T10:00:00Z"),
        ev("unlabeled", "Yuichi0515", "2026-12-08T10:05:00Z"),
    ]
    assert not owner_labeled(events, "Yuichi0515", "human-approved", "2026-12-08T09:00:00Z")


def test_other_label_name_is_ignored():
    events = [ev("labeled", "Yuichi0515", "2026-12-08T10:00:00Z", name="bug")]
    assert not owner_labeled(events, "Yuichi0515", "human-approved", "2026-12-08T09:00:00Z")
