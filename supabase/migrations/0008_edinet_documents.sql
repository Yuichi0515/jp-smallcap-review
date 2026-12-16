-- EDINET の書類一覧（edinet_documents）と、EDINET コードと銘柄コードの対応表（edinet_codes）。
-- 市場データなので、バッチ（service_role）だけが書き込み、ログイン済みユーザーは読み取りのみ。

create table edinet_documents (
  doc_id text primary key,
  edinet_code text,
  sec_code text,
  -- stocks.code に当たるもの。stocks に無いときは null（外部キーは付けない）
  code text,
  issuer_edinet_code text,
  doc_type_code text not null,
  filer_name text,
  period_start date,
  period_end date,
  submitted_at timestamptz,
  doc_description text,
  withdrawal_status text,
  csv_flag boolean,
  file_date date not null,
  processed_at timestamptz,
  process_error text
);

create index edinet_documents_type_processed_idx
  on edinet_documents (doc_type_code, processed_at);

-- 大量保有報告書の「発行者の EDINET コード」から銘柄コードを引くための対応表
create table edinet_codes (
  edinet_code text primary key,
  code text not null,
  updated_at timestamptz not null default now()
);

alter table edinet_documents enable row level security;
create policy edinet_documents_read on edinet_documents for select to authenticated using (true);
alter table edinet_codes enable row level security;
create policy edinet_codes_read on edinet_codes for select to authenticated using (true);

-- Supabase は新しいテーブルを自動で公開しないため、必要なロールに明示的に付与する（anon には付与しない）。
grant select, insert, update, delete on edinet_documents, edinet_codes to service_role;
grant select on edinet_documents, edinet_codes to authenticated;
