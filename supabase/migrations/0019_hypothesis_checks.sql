-- 決算後の仮説の自動検証（hypothesis_checks）と、通知設定の type hypothesis_check を足す。
-- バッチ（service_role）が書き、本人は読むだけ。既存の行・データは変えない。
create table hypothesis_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  hypothesis_id uuid not null references hypotheses(id) on delete cascade,
  code text not null,
  disclosed_date date not null,
  op_growth numeric,
  sales_growth numeric,
  forecast_op_before numeric,
  forecast_op_now numeric,
  price_start numeric,
  price_now numeric,
  verdict text not null check (verdict in ('on_track', 'warning')),
  reasons jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (hypothesis_id, disclosed_date)
);

alter table hypothesis_checks enable row level security;
create policy hypothesis_checks_select on hypothesis_checks
  for select to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on hypothesis_checks to service_role;
grant select on hypothesis_checks to authenticated;

alter table notification_rules drop constraint if exists notification_rules_type_check;
alter table notification_rules add constraint notification_rules_type_check check (type in (
  'stop_loss', 'target', 'new_candidate', 'kiyohara_change', 'volume_surge', 'review_due',
  'catalyst_activist', 'catalyst_kiyohara_realistic', 'catalyst_tob',
  'catalyst_dividend', 'earnings_date', 'hypothesis_break',
  'disclosure_earnings', 'disclosure_large_holding',
  'hypothesis_check'
));
