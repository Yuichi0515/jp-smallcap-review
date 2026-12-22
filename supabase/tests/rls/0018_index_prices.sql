-- 0022 で追加した index_prices のアクセス制御のテスト。
-- ユーザー A = ...0a。

-- 準備（postgres ロール）
insert into index_prices (index_code, trade_date, open, high, low, close) values
  ('TOPIX', '2026-09-01', 2800, 2830, 2790, 2820);

-- ログイン済みユーザーは読め、書けない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from index_prices where index_code = 'TOPIX';
  if n <> 1 then raise exception 'authenticated が index_prices を読めない（% 件）', n; end if;

  begin
    insert into index_prices (index_code, trade_date, close) values ('TOPIX', '2026-09-02', 2830);
    raise exception 'authenticated が index_prices を insert できてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    update index_prices set close = 1 where index_code = 'TOPIX';
    raise exception 'authenticated が index_prices を update できてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from index_prices where index_code = 'TOPIX';
    raise exception 'authenticated が index_prices を delete できてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- anon は読めない
begin;
set local role anon;
do $$
begin
  begin
    perform 1 from index_prices;
    raise exception 'anon が index_prices を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 後始末
delete from index_prices where index_code = 'TOPIX' and trade_date = '2026-09-01';
