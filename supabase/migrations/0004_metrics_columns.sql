-- 指標の保存用に、metrics_daily へ列を足す。
-- 既存の列とデータは変えない。テーブル単位の権限と RLS は 0001、0002 のとおり。
-- 既存の列の意味: net_cash_ultimate＝究極のネットキャッシュ、net_cash_ratio＝究極のネットキャッシュ比率、
-- growth_rate＝売上高成長率、flags＝警告フラグ。
alter table metrics_daily
  add column if not exists op_growth numeric,
  add column if not exists avg_turnover_20d numeric,
  add column if not exists dividend_yield numeric,
  add column if not exists payout_ratio numeric,
  add column if not exists ma_gap_25d numeric,
  add column if not exists volume_ratio numeric,
  add column if not exists position_52w numeric,
  add column if not exists kiyohara_level text,
  add column if not exists temperature text;
