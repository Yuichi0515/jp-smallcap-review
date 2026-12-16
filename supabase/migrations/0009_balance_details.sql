-- 有価証券報告書・半期報告書から取り出した、有利子負債と棚卸資産など（balance_details）。
-- 市場データなので、バッチ（service_role）だけが書き込み、ログイン済みユーザーは読み取りのみ。

create table balance_details (
  code text not null references stocks(code),
  period_end date not null,
  doc_id text not null,
  doc_type_code text not null,
  -- 連結の値なら true、個別なら false
  consolidated boolean not null,
  interest_bearing_debt numeric,
  -- 有利子負債の内訳（要素 ID → 金額）
  debt_items jsonb not null default '{}',
  inventories numeric,
  total_assets numeric,
  submitted_at timestamptz,
  primary key (code, period_end)
);

alter table balance_details enable row level security;
create policy balance_details_read on balance_details for select to authenticated using (true);

-- Supabase は新しいテーブルを自動で公開しないため、必要なロールに明示的に付与する（anon には付与しない）。
grant select, insert, update, delete on balance_details to service_role;
grant select on balance_details to authenticated;
