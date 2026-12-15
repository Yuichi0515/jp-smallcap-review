# CLAUDE.md（AI への指示書）

このリポジトリは、日本の小型株を観察・検証する個人用サービスです。人間はコードを書かず、レビューもしません。
AI が issue を実装し、別の AI がレビューし、CI がすべて通ると自動でマージされます。

## 最初に読むもの

- 守りのルール: [docs/rules/guardrails.md](docs/rules/guardrails.md)（**必ず守る。変更しない**）
- セットアップと知見: [docs/setup.md](docs/setup.md)、[supabase/README.md](supabase/README.md)
- 開発ログ: [docs/dev-log/](docs/dev-log/)
- 障害時の対応手順: [docs/runbook.md](docs/runbook.md)

## 役割とスキル

| 役割 | スキル | いつ |
| --- | --- | --- |
| issue 作成（人間と対話） | `.claude/skills/create-issue/SKILL.md` | 人間が作りたいものを話したとき |
| 実装役 | `.claude/skills/implement-issue/SKILL.md` | `ai-task` ラベルの issue、失敗時の自己修復 |
| レビュー役 | `.claude/skills/review-pr/SKILL.md` | PR が作られた・更新されたとき |
| 振り返り役 | `.claude/skills/weekly-retro/SKILL.md` | 毎週日曜 |

## リポジトリ構成

| フォルダ | 内容 |
| --- | --- |
| `batch/` | Python 3.12 の日次バッチ。`pip install -e ".[dev]"` のあと `ruff check .`、`ruff format --check .`、`pytest` |
| `supabase/migrations/` | テーブル定義と RLS。番号順に追加し、既存ファイルは書き換えない |
| `supabase/tests/rls/` | RLS のテスト（`scripts/run-rls-tests.sh`） |
| `web/` | Next.js の Web アプリ（M3）。`npm ci` のあと `npm run lint`、`npm run typecheck`、`npm test`、`npm run build` |
| `android/` | Kotlin と Jetpack Compose の閲覧用アプリ（M5）。`cd android && ./gradlew lintDebug testDebugUnitTest assembleDebug`。鍵は `android/local.properties`（コミットしない）から読む |
| `docs/dev-log/` | issue ごとの仮説と結果、週次の振り返り |

## コードの決まり

- コメント、docstring、ドキュメント、PR、issue のコメントは日本語で書く。
- 鍵やトークンはコードに書かない。環境変数から読み、値をログに出さない。
- テーブルを追加するマイグレーションでは、必要なロールへの `grant` も書く（Supabase は新しいテーブルを自動で公開しない）。
- ユーザーのデータを持つテーブルには RLS を有効にし、`supabase/tests/rls/` にテストを足す。
- 1 つの PR の変更は 400 行まで（docs/dev-log/ は除く）。超えそうなら issue を分けるよう提案する。

## 開発を速く進めるための運用（スレッドの Claude 向け）

**この節は、project のスレッドで動く Claude 向けです。GitHub Actions 上の実装役とレビュー役は対象外で、それぞれのスキルの手順（`gh issue view`、`gh pr create` など）に従ってください。実装役は `gh api` を使えません。**

- issue は、実装役が 1 回で 400 行以内に収められる大きさで最初から出す。目安は「画面 1 つ」「計算関数 1 つ」「保存処理 1 つ」。大きいと実装役が PR を出さずに止まり、分け直しで時間を失う。
- 実装役は同時に 1 件しか動かない。動いていなければ、待機中の issue に `ai-task` を付けて次を始める。付けるのは同時に 2 件まで（1 件は順番待ち）。4 時間おきの見回りを待たない。
- 確認は 20 分おきの予約（`send_later`）で行う。PR の `guard` が通信エラー（SSL や接続切れ）で赤のときは、`gh api -X POST repos/<owner>/<repo>/actions/workflows/guard.yml/dispatches -f ref=main -f 'inputs[pr]=<番号>'` で再実行する。
- ゆっちさんが `human-approved` ラベルを付けると、`guard` は自動で再実行される。承認待ちの PR は、中身と確認してほしい点を最初に書いて、1 度だけ伝える。
- 実装役が行数の上限で止まったときは、実装役の分け方の提案をそのまま使って issue を出し直し、元の issue は閉じる。動く実装は `ai/issue-<番号>` ブランチに残っているので、新しい issue の参考に書く。
- スレッドの Claude は、`gh pr` や `gh workflow run` が GraphQL を使うため使えないことがある。その場合は `gh api`（REST）を使う。

## 知見（振り返りで追記する）

- このリポジトリは SHA-256 形式。GitHub Actions の checkout では `GIT_DEFAULT_HASH: sha256` と `ref:` を指定する。
- J-Quants V2 は API キー方式。`x-api-key` ヘッダーに入れる。
