-- フェーズ2: AI 分析レポート（claude.ai で手動で分析した結果を貼り戻して保存する）
--   * framework: どの視点で分析したか（清原流 kiyohara / 遠藤流 endo）
--   * verdict  : 結論（buy_now 今すぐ買う / watch カタリストが出るまで監視 / avoid 手出し無用）
--   * hypothesis_id: ひも付ける仮説（任意）。仮説を消してもレポートは残す
--   * sources  : 本文から拾った参照元の URL の配列
--   * 分析テンプレート（analysis_templates）と template_id は、コピー用の指示文を作るときに足す

create table analysis_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null references stocks(code),
  hypothesis_id uuid references hypotheses(id) on delete set null,
  framework text not null check (framework in ('kiyohara','endo')),
  verdict text not null check (verdict in ('buy_now','watch','avoid')),
  body text not null check (length(body) between 1 and 50000),
  sources jsonb not null default '[]'::jsonb,
  input_snapshot jsonb,
  created_at timestamptz not null default now()
);

create index analysis_reports_user_code_created_idx
  on analysis_reports (user_id, code, created_at desc);

alter table analysis_reports enable row level security;
create policy analysis_reports_owner on analysis_reports for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on analysis_reports to service_role;
grant select, insert, update, delete on analysis_reports to authenticated;
