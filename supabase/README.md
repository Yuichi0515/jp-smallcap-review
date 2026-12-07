# supabase

- `migrations/` : テーブル定義と RLS。番号順に適用します。
- 市場データ（`stocks` など）はバッチ（service_role）だけが書き込み、ログイン済みユーザーは読み取り専用です。
- ユーザーのデータは `user_id = auth.uid()` の行だけ読み書きできます。
