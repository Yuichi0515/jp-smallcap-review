# セットアップ手順

鍵やパスワードは **チャットに貼らず**、下記の場所に直接入力してください。リポジトリにはコミットしません。

## 1. Supabase

1. [Supabase](https://supabase.com/) でプロジェクトを作成します（リージョンは Tokyo）。
2. SQL Editor で `supabase/migrations/` のファイルを番号順（`0001_init.sql`、`0002_grants.sql`）に実行します。Supabase は新しいテーブルを自動では Data API に公開しないため、`0002_grants.sql` の権限付与が必要です。
3. Project Settings → API から次の 2 つを控え、GitHub の **Settings → Secrets and variables → Actions** に登録します。
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`（service_role の鍵。Web やアプリには絶対に入れない）
4. Authentication で自分用のユーザーを 1 つ作ります（メールとパスワード）。サインアップは無効にします。

## 2. J-Quants（Free）

1. [J-Quants](https://jpx-jquants.com/) に Free プランで登録します。
2. ダッシュボードで API キーを発行し、GitHub Secrets に `JQUANTS_API_KEY` として登録します（M1 から使用）。V2 は API キー方式のため、Google アカウントでログインしていてもパスワードは不要です。リクエストでは `x-api-key` ヘッダーに入れます。

## 3. 動作確認

GitHub の **Actions → Batch healthcheck → Run workflow** を実行し、緑になれば M0 の完了条件（Supabase に接続できる）を満たします。

## 4. AI 開発環境（M0.5）

issue を登録すると、AI が実装、レビュー、マージまで自動で進める仕組みです。全体の流れとルールは [docs/rules/guardrails.md](rules/guardrails.md) と [CLAUDE.md](../CLAUDE.md) にあります。

### 4-1. Claude の認証トークンを登録する

1. [Claude の GitHub App](https://github.com/apps/claude) がこのリポジトリに入っていることを確認します。
2. PC のターミナルで `claude setup-token` を実行し、ブラウザで Pro プランのアカウントにログインします。表示されたトークンをコピーします。
3. GitHub の **Settings → Secrets and variables → Actions → New repository secret** で、名前を `CLAUDE_CODE_OAUTH_TOKEN` にして貼り付けます。トークンはチャットには貼りません。

### 4-2. リポジトリの設定

1. **Settings → General → Pull Requests** で「Allow auto-merge」と「Automatically delete head branches」をオンにします。
2. **Settings → Rules → Rulesets → New branch ruleset** で、main に次のルールを作ります。
   - Target branches: Default branch
   - Bypass list: Repository admin（緊急時と M0.5 の PR をゆっちさんがマージするため）
   - Require a pull request before merging: オン（Required approvals は 0、「Require review from Code Owners」はオン）
   - Require status checks to pass: オン。`batch`、`gitleaks`、`security-scan`、`rls-test`、`guard`、`ai-review` を追加
   - Block force pushes: オン
3. ルールを作ったあと、**Settings → Secrets and variables → Actions → Variables** で `AI_AUTO_MERGE` を `true` にします。これで自動マージが動き始めます。

モデルを変えたいときは、同じ Variables に `AI_IMPLEMENT_MODEL`（実装役、既定は `sonnet`）と `AI_REVIEW_MODEL`（レビュー役、既定は `sonnet`）を登録します。

### 4-3. 動作確認

**Issues → New issue → 「AI に実装してもらう」** で、小さなテスト用の issue を登録します。例:

- 目的: バッチのバージョンを表示できるようにする
- 受け入れ条件: 「`python -m jpsc.version` を実行したとき、`0.1.0` と表示される」

`ai-task` ラベルが付いた issue を登録すると、実装役が PR を出し、レビュー役の承認と CI の緑で自動マージされ、issue が閉じれば完了です。

### ラベル

| ラベル | 意味 |
| --- | --- |
| `ai-task` | 実装役が対応する issue。付けると実装が始まる |
| `ai-working` | 実装役が作業中 |
| `ai-auto` | 失敗から自動で起票された issue |
| `needs-human` | 自己修復の上限に達したなど、人の判断が必要。補足をコメントしてから外し、`ai-task` を付け直すと再開する |

## あとで必要になるもの

| いつ | 何を |
| --- | --- |
| M3 | Vercel のアカウントとリポジトリ連携、SBI 証券 CSV のマスク済みサンプル |
| M4〜M5 | Firebase プロジェクトと通知送信用サービスアカウント鍵、Android Studio |
