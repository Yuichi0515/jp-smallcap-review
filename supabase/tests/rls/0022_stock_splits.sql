-- 0027 で追加した stock_splits のアクセス制御のテスト。
-- ユーザー A = ...0a。

-- 準備（postgres ロール）
insert into stocks (code, name) values ('99270', 'テスト分割') on conflict do nothing;
insert into stock_splits (code, ex_date, factor) values ('99270', '2026-09-01', 0.5);

-- ログイン済みユーザーは読め、書けない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from stock_splits where code = '99270';
  if n <> 1 then raise exception 'authenticated が stock_splits を読めない（% 件）', n; end if;

  begin
    insert into stock_splits (code, ex_date, factor) values ('99270', '2026-09-02', 0.5);
    raise exception 'authenticated が stock_splits を insert できてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    update stock_splits set factor = 1 where code = '99270';
    raise exception 'authenticated が stock_splits を update できてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from stock_splits where code = '99270';
    raise exception 'authenticated が stock_splits を delete できてしまう';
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
    perform 1 from stock_splits;
    raise exception 'anon が stock_splits を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 後始末
delete from stock_splits where code = '99270' and ex_date = '2026-09-01';
delete from stocks where code = '99270';
