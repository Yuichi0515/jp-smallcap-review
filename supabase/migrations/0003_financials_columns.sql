-- 財務情報サマリー（/fins/summary）の取り込み用に、financial_statements へ列を足す。
-- 既存の列とデータは変えない。テーブル単位の権限と RLS は 0001、0002 のとおり。
alter table financial_statements
  add column if not exists disc_no text,
  add column if not exists doc_type text,
  add column if not exists period_end date,
  add column if not exists fiscal_year_end date,
  add column if not exists sales numeric,
  add column if not exists op_income numeric,
  add column if not exists ordinary_income numeric,
  add column if not exists shareholders_equity numeric,
  add column if not exists forecast_sales numeric,
  add column if not exists forecast_op_income numeric,
  add column if not exists forecast_net_profit numeric,
  add column if not exists dividend_annual numeric,
  add column if not exists forecast_dividend_annual numeric,
  add column if not exists payout_ratio numeric,
  add column if not exists treasury_shares numeric;
