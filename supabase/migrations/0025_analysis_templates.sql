-- AI 分析レポートを合流（merged）の視点でも保存できるようにし、分析の指示文（テンプレート）を DB に置く。
--   * analysis_reports.framework の check を kiyohara、endo、merged の 3 つに広げる。既存の行は変えない
--   * analysis_templates: 本人だけが読み書きできる指示文。有効な版は (user_id, framework) ごとに 1 つだけ
--   * 指示文の本文はここには書かない（このリポジトリの外から登録する）
-- 何度実行しても失敗しない。

alter table analysis_reports drop constraint if exists analysis_reports_framework_check;
alter table analysis_reports add constraint analysis_reports_framework_check
  check (framework in ('kiyohara', 'endo', 'merged'));

create table if not exists analysis_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  framework text not null check (framework in ('kiyohara', 'endo', 'merged')),
  version integer not null check (version >= 1),
  body text not null check (length(body) between 1 and 20000),
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, framework, version)
);

create unique index if not exists analysis_templates_one_active_key
  on analysis_templates (user_id, framework) where is_active;

alter table analysis_templates enable row level security;
drop policy if exists analysis_templates_owner on analysis_templates;
create policy analysis_templates_owner on analysis_templates for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on analysis_templates to service_role;
grant select, insert, update, delete on analysis_templates to authenticated;
