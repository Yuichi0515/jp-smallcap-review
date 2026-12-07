# セットアップ手順（M0）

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

## あとで必要になるもの

| いつ | 何を |
| --- | --- |
| M0.5 | `claude setup-token` で作った認証トークンを `CLAUDE_CODE_OAUTH_TOKEN` として登録 |
| M3 | Vercel のアカウントとリポジトリ連携、SBI 証券 CSV のマスク済みサンプル |
| M4〜M5 | Firebase プロジェクトと通知送信用サービスアカウント鍵、Android Studio |
