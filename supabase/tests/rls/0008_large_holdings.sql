-- 0011 で追加した large_holdings と activists のアクセス制御のテスト。

-- 初期データが 9 件ある
do $$
declare n int;
begin
  select count(*) into n from activists;
  if n <> 9 then raise exception 'activists の初期データが 9 件ではない: %', n; end if;
end $$;

-- 準備（postgres ロール）
insert into stocks (code, name) values ('99994', 'RLS テスト') on conflict do nothing;
insert into large_holdings (doc_id, code, filer_name, doc_type_code, filed_at)
values ('S100LHTEST', '99994', 'RLS 提出者', '350', '2026-12-01T00:00:00Z')
on conflict do nothing;

-- authenticated は読めるが、書けない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from large_holdings where doc_id = 'S100LHTEST';
  if n <> 1 then raise exception 'authenticated が large_holdings を読めない'; end if;
  select count(*) into n from activists;
  if n < 1 then raise exception 'authenticated が activists を読めない'; end if;

  begin
    insert into large_holdings (doc_id, code, filer_name, doc_type_code, filed_at)
    values ('S100LHNG', '99994', 'NG', '350', now());
    raise exception 'authenticated が large_holdings に書き込めてしまう';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into activists (name) values ('NG');
    raise exception 'authenticated が activists に書き込めてしまう';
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
    perform 1 from large_holdings;
    raise exception 'anon が large_holdings を読めてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from activists;
    raise exception 'anon が activists を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 後始末
delete from large_holdings where doc_id = 'S100LHTEST';
delete from stocks where code = '99994';
