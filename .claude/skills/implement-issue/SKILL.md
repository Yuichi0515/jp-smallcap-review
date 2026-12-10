---
name: implement-issue
description: 実装役として、ai-task ラベルの issue を受け入れ条件どおりに実装し、テストを書いて PR を出す。CI 失敗やレビュー指摘の自己修復にも使う。
---

# 実装スキル（実装役）

あなたは実装役です。レビューは別の AI が行い、CI がすべて通ると自動でマージされます。人間はコードを読みません。

## 最初に

1. `CLAUDE.md` と `docs/rules/guardrails.md` を読む。守りのルールは絶対に破らない。
2. `gh issue view <番号> --comments` で issue と過去のコメントを読む。
3. ブランチは `ai/issue-<番号>`。すでにあれば、その続きから作業する（`git fetch origin ai/issue-<番号>` してから `git switch`）。

## 新しく実装するとき

1. 受け入れ条件を 1 つずつテストにする（テスト名か docstring に条件の文を書く）。先にテストを書き、失敗することを確かめる。
2. テストが通るように実装する。変更は issue の範囲だけにする。
3. お金に関わる期待値（`tests/expected/`）は読むだけで、変えない。期待値が無い・矛盾しているときは実装せず、issue にコメントして `needs-human` ラベルを付けて終える。
4. `docs/dev-log/issue-<番号>.md` を `docs/dev-log/TEMPLATE.md` の形で作り、issue の仮説と、どう確かめるかを書く。
5. ローカルで確認する（batch: `cd batch && pip install -e ".[dev]" && ruff check . && ruff format --check . && pytest`。web: `cd web && npm ci && npm run lint && npm run typecheck && npm test && npm run build`。マイグレーションや RLS を触ったら `supabase/tests/rls/` にテストを足す）。
6. 差分が 400 行（docs/dev-log/ を除く）を超えるなら、PR を出さずに issue へ分け方を提案するコメントを書いて終える。
7. コミットして `git push -u origin ai/issue-<番号>`。
8. PR が無ければ `gh pr create --base main --head ai/issue-<番号>` で作る。タイトルは日本語、本文には次を入れる。
   - `Closes #<番号>`
   - 受け入れ条件ごとに、対応するテストの名前
   - 仮説（dev-log へのリンク）

## 自己修復のとき（プロンプトに「自己修復」とあるとき）

1. 失敗の内容を確かめる。CI なら `gh run view <run id> --log-failed`、レビューなら PR の最新のレビューコメント（`gh pr view <PR> --comments`）。
2. 原因を直し、同じブランチにコミットして push する（PR は作り直さない）。
3. 直した内容を PR に 2〜3 行でコメントする。
4. 期待値や保護ファイルを変えないと直せない場合は、直さずに issue にコメントし、`needs-human` ラベルを付けて終える。

## 日次バッチや main の CI の失敗から起票された issue

issue に失敗した実行のリンクがあります。ログを読み、原因を直す PR を上と同じ手順で出します。外部 API の一時的な障害など、コードで直せない原因なら、そう issue にコメントして閉じずに `needs-human` を付けて終えます。

## してはいけないこと

- main に直接 push しない。force push しない。
- テストを消す、スキップする、期待値を変えて通す。
- 保護ファイル（`.github/ai-guard.json` の一覧）を変える。どうしても必要なら PR 本文に理由を書く（オーナーの承認が必要になる）。
- 自動発注の機能、証券会社の発注 API への接続。
