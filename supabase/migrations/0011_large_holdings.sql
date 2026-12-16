-- 大量保有報告書（large_holdings）とアクティビスト一覧（activists）。
-- 市場データなので、バッチ（service_role）だけが書き込み、ログイン済みユーザーは読み取りのみ。

create table activists (
  id bigint generated always as identity primary key,
  name text not null unique,
  aliases text[] not null default '{}',
  note text
);

create table large_holdings (
  doc_id text primary key,
  -- 発行者の銘柄コード
  code text not null references stocks(code),
  filer_name text not null,
  doc_type_code text not null,
  -- 保有割合。0.0712 のように 1 を 100% とする
  ratio numeric,
  -- 前回の報告の保有割合（変更報告書のみ）
  ratio_prev numeric,
  -- 保有目的
  purpose text,
  filed_at timestamptz not null,
  activist_id bigint references activists(id),
  is_activist boolean not null default false
);

create index large_holdings_code_filed_at_idx on large_holdings (code, filed_at desc);

alter table activists enable row level security;
alter table large_holdings enable row level security;
create policy activists_read on activists for select to authenticated using (true);
create policy large_holdings_read on large_holdings for select to authenticated using (true);

-- Supabase は新しいテーブルを自動で公開しないため、必要なロールに明示的に付与する（anon には付与しない）。
grant select, insert, update, delete on activists to service_role;
grant select, insert, update, delete on large_holdings to service_role;
grant select on activists to authenticated;
grant select on large_holdings to authenticated;

-- 初期データ（よく知られた名前だけ。増やすのは Web の編集画面ができてから）
insert into activists (name, aliases) values
  ('ストラテジックキャピタル', '{}'),
  ('オアシス・マネジメント', '{"Oasis Management"}'),
  ('エフィッシモ・キャピタル・マネージメント', '{"Effissimo"}'),
  ('シティインデックスイレブンス', '{"南青山不動産","レノ","エスグラントコーポレーション","オフィスサポート"}'),
  ('3D インベストメント・パートナーズ', '{"3D Investment Partners"}'),
  ('ダルトン・インベストメンツ', '{"Dalton Investments","NAVF"}'),
  ('ひびき・パース・アドバイザーズ', '{"Hibiki Path Advisors"}'),
  ('いちごアセットマネジメント', '{}'),
  ('アスリード・キャピタル', '{"Asuryed Capital"}');
