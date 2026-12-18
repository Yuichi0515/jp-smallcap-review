-- EDINET の指標（現実的なネットキャッシュ、修正 PER など）を日ごとに保存する（metrics_edinet_daily）。
-- 市場データなので、バッチ（service_role）だけが書き込み、ログイン済みユーザーは読み取りのみ。

create table metrics_edinet_daily (
  code text not null references stocks(code),
  metric_date date not null,
  nc_realistic numeric,
  nc_ratio_realistic numeric,
  adjusted_per numeric,
  kiyohara_level text,
  inventory_ratio numeric,
  edinet_flags jsonb not null default '[]',
  owner_ratio numeric,
  -- 計算に使った balance_details と shareholders の書類
  balance_doc_id text,
  holders_doc_id text,
  computed_at timestamptz not null default now(),
  primary key (code, metric_date)
);

alter table metrics_edinet_daily enable row level security;
create policy metrics_edinet_daily_read on metrics_edinet_daily for select to authenticated using (true);

-- Supabase は新しいテーブルを自動で公開しないため、必要なロールに明示的に付与する（anon には付与しない）。
grant select, insert, update, delete on metrics_edinet_daily to service_role;
grant select on metrics_edinet_daily to authenticated;
