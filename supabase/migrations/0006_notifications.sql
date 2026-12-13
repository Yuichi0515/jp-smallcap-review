-- M4: 通知の設定（notification_rules）と、通知履歴（notifications）の追加の列。
-- 既存の列とデータは変えない。

create table notification_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in (
    'stop_loss', 'target', 'new_candidate', 'kiyohara_change', 'volume_surge', 'review_due'
  )),
  enabled boolean not null default true,
  priority text not null check (priority in ('high', 'mid', 'low')),
  params jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  unique (user_id, type)
);

alter table notification_rules enable row level security;
create policy notification_rules_owner on notification_rules
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Supabase は新しいテーブルを自動で公開しないため、必要なロールに明示的に付与する（anon には付与しない）。
grant select, insert, update, delete on notification_rules to service_role;
grant select, insert, update, delete on notification_rules to authenticated;

alter table notifications
  add column if not exists code text references stocks (code),
  add column if not exists priority text check (priority in ('high', 'mid', 'low')),
  add column if not exists detail jsonb not null default '{}',
  add column if not exists notify_date date,
  add column if not exists sent_at timestamptz;

create index if not exists notifications_user_created_at_idx
  on notifications (user_id, created_at desc);
