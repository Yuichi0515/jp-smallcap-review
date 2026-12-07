-- Supabase は 2026-10-30 以降、public スキーマの新しいテーブルを Data API に自動公開しない。
-- 各ロールに必要な権限を明示的に付与する（RLS は 0001 のとおり変更なし）。
--   * service_role : バッチが使う。全テーブルを読み書きする。
--   * authenticated: ログイン済みの自分。市場データは読み取りのみ、ユーザーのデータは RLS の範囲で読み書き。
--   * anon         : 何も付与しない。

grant select, insert, update, delete on
  stocks, daily_prices, financial_statements, metrics_daily,
  screening_conditions, candidates, hypotheses, plans, trades,
  forecasts, reviews, improvement_proposals, notifications, devices
to service_role;

grant select on
  stocks, daily_prices, financial_statements, metrics_daily
to authenticated;

grant select, insert, update, delete on
  screening_conditions, candidates, hypotheses, plans, trades,
  forecasts, reviews, improvement_proposals, notifications, devices
to authenticated;
