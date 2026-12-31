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

無料プランの非公開リポジトリでは、main の保護ルールと GitHub の自動マージが使えません。そのため、必須チェックがすべて緑になった AI の PR を、専用のワークフロー（`ai-merge.yml`）がマージします。

1. **Settings → Secrets and variables → Actions → Variables** で `AI_AUTO_MERGE` を `true` にします。これで自動マージが動き始めます（`false` や未設定なら、マージはしません）。
2. モデルを変えたいときは、同じ Variables に `AI_IMPLEMENT_MODEL`（実装役、既定は `sonnet`）と `AI_REVIEW_MODEL`（レビュー役、既定は `sonnet`）を登録します。

GitHub Pro にした場合は、**Settings → Rules → Rulesets** で main に「必須チェック 6 つ（`batch`、`gitleaks`、`security-scan`、`rls-test`、`guard`、`ai-review`）」「Code Owners の承認」「force push の禁止」を設定すると、保護ファイルの承認を仕組みで強制できます。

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

## 5. Web（M3）

1. [Vercel](https://vercel.com/) にログインし、**Add New → Project** で jp-smallcap-review を選びます。
2. **Root Directory** を `web` にします（Framework は Next.js が自動で選ばれます）。
3. **Environment Variables** に次の 2 つを登録してから Deploy します。値は Supabase の Project Settings → API Keys にあります。
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`（公開用の鍵。`sb_secret_` で始まる秘密の鍵や service_role の鍵は入れない）
4. 表示された URL を開き、1 で作った自分のユーザーでログインできれば完了です。

## 6. 通知（M4）

日次バッチ（Batch screening）の最後に、通知を判定して `notifications` に保存し、スマホに送ります。鍵が無いあいだは送信を飛ばし、通知は Web の `/notifications` で見られます。

1. [Firebase コンソール](https://console.firebase.google.com/) でプロジェクトを作ります。
2. **プロジェクトの設定 → サービス アカウント** で「新しい秘密鍵を生成」を押し、JSON をダウンロードします。
3. GitHub Secrets に `FIREBASE_SERVICE_ACCOUNT` として、JSON の中身を全部貼り付けます。
4. スマホで受け取るには、7 の Android アプリを入れてログインします。ログインすると端末が自動で登録されます（`devices`）。

## 7. Android アプリ（M5）

アプリはストアに公開せず、自分の端末に直接入れます。鍵は `android/local.properties` に書き、コミットしません（`.gitignore` 済み）。

1. PC に [Android Studio](https://developer.android.com/studio) を入れ、リポジトリの `android/` フォルダを開きます。
2. `android/local.properties.example` をコピーして `android/local.properties` を作り、次を埋めます（Android Studio が書いた `sdk.dir` の行は残します）。
   - `SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY`: Web（5）と同じ公開用の値。秘密の鍵は入れない
   - `WEB_URL`: Vercel の URL（「Web で開く」に使う）
3. 通知を受け取るには、Firebase（6）のプロジェクトに Android アプリを追加します。パッケージ名は `jp.smallcap.review` です。ダウンロードされる `google-services.json` はリポジトリに置かず、中の値を `local.properties` に写します。
   - `FIREBASE_PROJECT_ID` ← `project_info.project_id`
   - `FIREBASE_SENDER_ID` ← `project_info.project_number`
   - `FIREBASE_APP_ID` ← `client[0].client_info.mobilesdk_app_id`
   - `FIREBASE_API_KEY` ← `client[0].api_key[0].current_key`
4. 端末で「開発者向けオプション」の USB デバッグを有効にし、PC につなぎます。
5. Android Studio の ▶（Run）で端末に入れます。Web と同じメールとパスワードでログインし、通知の許可を求められたら許可します。

Firebase の値が無いあいだも、通知一覧・サマリー・保有の画面は使えます（通知タブに「通知の設定がありません」と出ます）。

## 8. 運用開始（M6）

### 8-1. J-Quants を Light に切り替える

1. [J-Quants](https://jpx-jquants.com/) にログインし、プランを Light に変更します（月額。料金はサイトで確認してください）。
2. ダッシュボードで API キーを確認します。キーが変わっていたら、GitHub Secrets の `JQUANTS_API_KEY` を新しい値で上書きします（変わっていなければ何もしません）。
3. GitHub の **Settings → Secrets and variables → Actions → Variables** で、`JQUANTS_PLAN` を `light` にします（無ければ New repository variable で作ります）。
4. Free の間に取り込めていない約 12 週分を取り込みます。**Actions → Batch backfill → Run workflow** で、開始日に「切り替え前に取り込めていた最後の日の翌日」、終了日に「切り替えた日の前の営業日」を入れて実行します。Light は 1 分 60 回まで呼べるため、Free より大幅に短く終わります。
   続けて **Actions → Batch daily → Run workflow** で、対象日に同じ終了日を入れて実行します（指標をその日まで進めておくと、次の 18 時から当日分が自動で続きます）。
5. 翌営業日の 18 時以降に Batch daily と Batch screening が緑になり、Web の候補の日付が当日になっていれば完了です。

元に戻すときは、`JQUANTS_PLAN` を `free` にします。

### 8-2. 日次処理を Supabase から起動する

GitHub Actions の定時実行は、このリポジトリでは 15〜21 時間遅れたり飛ばされたりします。Supabase の pg_cron から毎営業日 18:00 に起動します。

1. GitHub の **Settings（右上のアイコン）→ Developer settings → Personal access tokens → Fine-grained tokens → Generate new token** を開きます。
   - Repository access: **Only select repositories** で jp-smallcap-review だけ
   - Permissions: **Actions** を **Read and write**（ほかは触らない）
   - 有効期限: 1 年など。期限が来ると起動が止まるので、カレンダーに入れておきます
2. Supabase の **SQL Editor** で、次の 1 行の `<トークン>` を書き換えて実行します。トークンはチャットや issue に貼りません。

   ```sql
   select vault.create_secret('<トークン>', 'github_dispatch_token');
   ```

3. 続けて、[`supabase/ops/batch_daily_schedule.sql`](../supabase/ops/batch_daily_schedule.sql) の中身をすべて貼り付けて実行します。
4. 動作確認として `select ops.dispatch_batch_daily();` を実行し、数秒後に GitHub の Actions に Batch daily が「workflow_dispatch」で出てくれば完了です。

うまく起動しないときは [障害時の対応手順](runbook.md) の「定時に起動しない」を見てください。

## 9. EDINET（フェーズ2）

有利子負債・棚卸資産・大株主・大量保有の取り込みで、EDINET API v2 を使います。API キーは無料です。

1. EDINET の「API 仕様書」のページから「API キーの発行」を開き、案内に従って登録します（無料。メールアドレスと電話番号の SMS 認証が必要です）。ポップアップを許可しないと画面が開かないことがあるので、ブラウザーで許可してください。
2. 発行された API キー（Subscription-Key）を、GitHub の Secrets に `EDINET_API_KEY` という名前で登録します（Settings → Secrets and variables → Actions → New repository secret）。
3. キーはリポジトリや issue に書かないでください。

### 9-1. 初回の取り込み

1. GitHub の Actions → **Batch EDINET** → Run workflow を開きます。
2. `from` と `to` に書類一覧の期間を入れます（例: 2025-12-01 と 2025-12-31）。1 か月ずつ区切って実行してかまいません。有報は決算期末の約 3 か月後に出るため、1 年分を取り込むと、すべての会社の最新の有報がそろいます。
3. `limit` は、書類の中身を種類ごとに何件読むかの上限です（既定 2000）。読み残しがあれば、同じ期間でもう一度実行すると続きを読みます（何度実行しても結果は同じです）。
4. 平日 22:00（日本時間）に定時でも動きます。GitHub の定時実行は遅れるため、Supabase の SQL Editor で [`supabase/ops/batch_edinet_schedule.sql`](../supabase/ops/batch_edinet_schedule.sql) を 1 回実行して、Supabase から起動します（8-2 のトークンを使います）。毎回、直近 4 日分の書類と読み残しを読んで、指標（`metrics_edinet_daily`）を計算します。日次処理とは別のワークフローで、`metrics_daily` には書きません。

## 10. 過去の指標の計算（過去検証の準備）

過去検証は、過去の各営業日の指標（`metrics_daily`）を使います。日次処理は当日の分しか計算しないため、過去の分をまとめて計算します。日足と決算は取り込み済みのものを使います（J-Quants は呼びません）。

1. GitHub の Actions → **Batch metrics backfill** → Run workflow を開きます。
2. `from` と `to` に期間を入れます。最初は約 3 か月（2026-09-16 と 2026-12-12）がおすすめです。前半を調整用、後半を確認用にして、20 営業日後の成績まで見られます。
3. 18:00 の日次処理と同じ列で順番に動くため、日次処理の途中に始めても待ってから動きます。何度実行しても結果は同じです。
4. 期間を広げるときは、Supabase の Database → Usage でデータベースの容量を確かめてからにしてください。
5. 株式分割・併合（`stock_splits`）は日次処理が毎日記録します。過去の分を取り込むときは **Batch splits backfill** を使います。`from` は `metrics_from`（計算し直す開始日）の約 1 年前にします。分割・併合があった銘柄だけ指標を計算し直します。

## 11. 過去検証

1. 10 章で過去の指標を計算しておきます。
2. Web の条件チューニングで版を選び、「過去検証」の節で期間を確かめて「過去検証を実行」を押します。
3. ワークフロー **Batch backtest** が 15 分おきに依頼を見て処理し、終わると「過去検証の完了」の通知が届きます（GitHub の定時実行は遅れることがあります。急ぐときは Actions から手動で実行できます）。
4. 18:00〜20:00（日本時間）は日次処理の時間のため、依頼は 20:00 以降に処理されます。
5. TOPIX は実行のたびに 2024-09-01 から今日まで取り込みます。J-Quants のプランで取れないときは、TOPIX との差だけ「—」になります。

## あとで必要になるもの

| いつ | 何を |
| --- | --- |
| M3 | Vercel のアカウントとリポジトリ連携、SBI 証券 CSV のマスク済みサンプル |
| M4〜M5 | Firebase プロジェクトと通知送信用サービスアカウント鍵、Android Studio |
| M6 | J-Quants Light の契約、GitHub の fine-grained token（Actions の Read and write） |
| フェーズ2 | EDINET の API キー（Secret 名 `EDINET_API_KEY`、9 章） |
