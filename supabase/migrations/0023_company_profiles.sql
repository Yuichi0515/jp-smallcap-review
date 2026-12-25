-- 有価証券報告書から取り出した会社の属性（company_profiles）。合流戦略の「将来性スコア」に使う。
-- 書類の提出日（submitted_at）つきで持ち、過去検証で後から分かった情報を使わないようにする。
-- 市場データなので、バッチ（service_role）だけが書き込み、ログイン済みユーザーは読み取りのみ。

create table company_profiles (
  code text not null references stocks(code),
  period_end date not null,
  doc_id text not null,
  submitted_at timestamptz not null,
  -- 上場日
  listed_on date,
  president_name text,
  -- 創業者が現在の社長か。分からなければ null
  founder_active boolean,
  -- 判定に使った略歴の一文
  founder_evidence text,
  -- 従業員の平均年齢（歳）
  average_age numeric,
  primary key (code, period_end)
);

alter table company_profiles enable row level security;
create policy company_profiles_read on company_profiles for select to authenticated using (true);

-- Supabase は新しいテーブルを自動で公開しないため、必要なロールに明示的に付与する（anon には付与しない）。
grant select, insert, update, delete on company_profiles to service_role;
grant select on company_profiles to authenticated;
