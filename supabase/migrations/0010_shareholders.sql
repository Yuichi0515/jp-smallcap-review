-- 大株主と役員の持株（shareholders）。有価証券報告書の CSV から取り込む。
-- 市場データなので、バッチ（service_role）だけが書き込み、ログイン済みユーザーは読み取りのみ。

create table shareholders (
  id bigint generated always as identity primary key,
  code text not null references stocks(code),
  -- 書類の period_end
  as_of date not null,
  doc_id text not null,
  -- 大株主の順位。役員だけの行は null
  rank int,
  holder_name text not null,
  shares numeric,
  -- 発行済株式（自己株式を除く）に対する割合。0.253 のように 1 を 100% とする
  ratio numeric,
  is_officer boolean not null default false,
  officer_title text,
  -- 今回は常に null（後で AI レポートか手入力で埋める）
  is_founder_family boolean,
  unique (code, as_of, holder_name)
);

create index shareholders_doc_id_idx on shareholders (doc_id);

alter table shareholders enable row level security;
create policy shareholders_read on shareholders for select to authenticated using (true);

-- Supabase は新しいテーブルを自動で公開しないため、必要なロールに明示的に付与する（anon には付与しない）。
grant select, insert, update, delete on shareholders to service_role;
grant select on shareholders to authenticated;
