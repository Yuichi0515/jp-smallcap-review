-- 過去検証の依頼と結果（backtests）と、通知設定の type backtest_done を足す。
-- Web（本人）が status = 'requested' で依頼を入れ、バッチ（service_role）が結果を書く。
-- 既存の行・データは変えない。
create table backtests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  strategy text not null check (strategy in ('kiyohara', 'endo')),
  condition_id uuid references screening_conditions(id) on delete set null,
  params jsonb not null default '{}'::jsonb,
  train_from date not null,
  train_to date not null,
  test_from date not null,
  test_to date not null,
  status text not null default 'requested'
    check (status in ('requested', 'running', 'done', 'failed')),
  results jsonb,
  error text,
  requested_at timestamptz not null default now(),
  finished_at timestamptz,
  check (train_from <= train_to),
  check (test_from <= test_to)
);

alter table backtests enable row level security;
create policy backtests_select on backtests
  for select to authenticated using (user_id = auth.uid());
create policy backtests_insert on backtests
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'requested');

grant select, insert, update, delete on backtests to service_role;
grant select, insert on backtests to authenticated;

alter table notification_rules drop constraint if exists notification_rules_type_check;
alter table notification_rules add constraint notification_rules_type_check check (type in (
  'stop_loss', 'target', 'new_candidate', 'kiyohara_change', 'volume_surge', 'review_due',
  'catalyst_activist', 'catalyst_kiyohara_realistic', 'catalyst_tob',
  'catalyst_dividend', 'earnings_date', 'hypothesis_break',
  'disclosure_earnings', 'disclosure_large_holding',
  'hypothesis_check',
  'backtest_done'
));
