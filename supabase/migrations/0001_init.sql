-- M0: 初期スキーマ
-- 方針:
--   * 市場データ（stocks など）はバッチ（service_role）だけが書き込み、ログイン済みユーザーは読み取りのみ。
--   * ユーザーのデータは user_id = auth.uid() の行だけ読み書きできる（RLS）。
--   * 保有 5 銘柄の上限や損切り判定は M3 以降でアプリ側とテストで担保する。

create extension if not exists pgcrypto;

-- ===== 市場データ =====
create table stocks (
  code text primary key,
  name text not null,
  market text,
  sector text,
  updated_at timestamptz not null default now()
);

create table daily_prices (
  code text not null references stocks(code),
  trade_date date not null,
  open numeric, high numeric, low numeric, close numeric,
  volume numeric, turnover numeric,
  primary key (code, trade_date)
);

create table financial_statements (
  code text not null references stocks(code),
  disclosed_date date not null,
  period_type text not null,
  cash_eq numeric, total_assets numeric, equity numeric,
  cfo numeric, net_profit numeric, shares_outstanding numeric,
  raw jsonb,
  primary key (code, disclosed_date, period_type)
);

create table metrics_daily (
  code text not null references stocks(code),
  metric_date date not null,
  market_cap numeric, per numeric, pbr numeric, psr numeric,
  net_cash_ultimate numeric, net_cash_ratio numeric,
  growth_rate numeric,
  flags jsonb not null default '[]'::jsonb,
  primary key (code, metric_date)
);

-- ===== ユーザーのデータ =====
create table screening_conditions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  strategy text not null check (strategy in ('kiyohara','endo')),
  version int not null,
  params jsonb not null,
  is_active boolean not null default false,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, strategy, version)
);

create table candidates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  run_date date not null,
  code text not null references stocks(code),
  strategy text not null check (strategy in ('kiyohara','endo')),
  condition_id uuid references screening_conditions(id),
  score numeric,
  reasons jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, run_date, code, strategy)
);

create table hypotheses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null references stocks(code),
  body text not null,
  status text not null default 'open' check (status in ('open','confirmed','rejected','closed')),
  created_at timestamptz not null default now()
);

create table plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  hypothesis_id uuid references hypotheses(id) on delete set null,
  code text not null references stocks(code),
  entry_price numeric,
  stop_loss_pct numeric not null default 20,
  target_price numeric,
  budget_jpy numeric,
  status text not null default 'planned' check (status in ('planned','holding','closed','cancelled')),
  created_at timestamptz not null default now()
);

create table trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plan_id uuid references plans(id) on delete set null,
  code text not null references stocks(code),
  side text not null check (side in ('buy','sell')),
  quantity numeric not null check (quantity > 0), -- 単元未満株を含むため小数可
  price numeric not null check (price > 0),
  traded_at timestamptz not null,
  source text not null default 'manual' check (source in ('manual','sbi_csv'))
);

create table forecasts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null references stocks(code),
  horizon text not null check (horizon in ('1d','5d','20d','long')),
  made_at timestamptz not null default now(),
  due_date date not null,
  predicted jsonb not null,
  actual jsonb,
  verdict text check (verdict in ('hit','miss','partial'))
);

create table reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  body text,
  ai_result text,
  created_at timestamptz not null default now()
);

create table improvement_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target text not null check (target in ('screening','analysis')),
  body text not null,
  status text not null default 'proposed' check (status in ('proposed','adopted','rejected')),
  created_at timestamptz not null default now()
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  dedupe_key text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, dedupe_key)
);

create table devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fcm_token text not null unique,
  created_at timestamptz not null default now()
);

-- ===== RLS =====
alter table stocks enable row level security;
create policy stocks_read on stocks for select to authenticated using (true);
alter table daily_prices enable row level security;
create policy daily_prices_read on daily_prices for select to authenticated using (true);
alter table financial_statements enable row level security;
create policy financial_statements_read on financial_statements for select to authenticated using (true);
alter table metrics_daily enable row level security;
create policy metrics_daily_read on metrics_daily for select to authenticated using (true);

alter table screening_conditions enable row level security;
create policy screening_conditions_owner on screening_conditions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table candidates enable row level security;
create policy candidates_owner on candidates for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table hypotheses enable row level security;
create policy hypotheses_owner on hypotheses for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table plans enable row level security;
create policy plans_owner on plans for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table trades enable row level security;
create policy trades_owner on trades for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table forecasts enable row level security;
create policy forecasts_owner on forecasts for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table reviews enable row level security;
create policy reviews_owner on reviews for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table improvement_proposals enable row level security;
create policy improvement_proposals_owner on improvement_proposals for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table notifications enable row level security;
create policy notifications_owner on notifications for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table devices enable row level security;
create policy devices_owner on devices for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
