# CLAUDE.md（AI への指示書）

このリポジトリは、日本の小型株を観察・検証する個人用サービスです。人間はコードを書かず、レビューもしません。
AI が issue を実装し、別の AI がレビューし、CI がすべて通ると自動でマージされます。

## 最初に読むもの

- 守りのルール: [docs/rules/guardrails.md](docs/rules/guardrails.md)（**必ず守る。変更しない**）
- セットアップと知見: [docs/setup.md](docs/setup.md)、[supabase/README.md](supabase/README.md)
- 開発ログ: [docs/dev-log/](docs/dev-log/)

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
| `android/` | M5 で追加 |
| `docs/dev-log/` | issue ごとの仮説と結果、週次の振り返り |

## コードの決まり

- コメント、docstring、ドキュメント、PR、issue のコメントは日本語で書く。
- 鍵やトークンはコードに書かない。環境変数から読み、値をログに出さない。
- テーブルを追加するマイグレーションでは、必要なロールへの `grant` も書く（Supabase は新しいテーブルを自動で公開しない）。
- ユーザーのデータを持つテーブルには RLS を有効にし、`supabase/tests/rls/` にテストを足す。
- 1 つの PR の変更は 400 行まで（docs/dev-log/ は除く）。超えそうなら issue を分けるよう提案する。

## 知見（振り返りで追記する）

- このリポジトリは SHA-256 形式。GitHub Actions の checkout では `GIT_DEFAULT_HASH: sha256` と `ref:` を指定する。
- J-Quants V2 は API キー方式。`x-api-key` ヘッダーに入れる。
