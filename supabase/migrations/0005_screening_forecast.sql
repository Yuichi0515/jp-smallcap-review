-- M2: 候補の順位と、短期見通しの基準日・想定レンジの保存先を整える。
-- 既存の列とデータは変えない。テーブル単位の権限と RLS は 0001、0002 のとおり。
alter table candidates
  add column if not exists rank int;

alter table forecasts
  add column if not exists base_date date,
  add column if not exists base_close numeric,
  add column if not exists range_low numeric,
  add column if not exists range_high numeric,
  add column if not exists actual_close numeric,
  add column if not exists return_pct numeric;

-- 同じ日に再実行しても、見通しが 1 組になるようにする（base_date が null の既存行は対象外）。
create unique index if not exists forecasts_user_code_horizon_base_date_key
  on forecasts (user_id, code, horizon, base_date);

-- 同じ (user_id, strategy) で有効な条件は 1 つだけ。
create unique index if not exists screening_conditions_one_active_key
  on screening_conditions (user_id, strategy) where is_active;
