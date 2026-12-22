-- 指数の日々の四本値（index_prices）を足す。過去検証で候補の成績と TOPIX を比べるために使う。
-- 市場データなので、ログイン済みユーザーは読むだけ。書くのはバッチ（service_role）だけ。
-- 既存の行・データは変えない。
create table index_prices (
  index_code text not null,
  trade_date date not null,
  open numeric,
  high numeric,
  low numeric,
  close numeric,
  primary key (index_code, trade_date)
);

alter table index_prices enable row level security;
create policy index_prices_select on index_prices
  for select to authenticated using (true);

grant select, insert, update, delete on index_prices to service_role;
grant select on index_prices to authenticated;
