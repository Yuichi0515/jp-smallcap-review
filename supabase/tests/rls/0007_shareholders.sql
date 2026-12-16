-- 0010 で追加した shareholders のアクセス制御のテスト。

-- 準備（postgres ロール）
insert into stocks (code, name) values ('99993', 'RLS テスト') on conflict do nothing;
insert into shareholders (code, as_of, doc_id, rank, holder_name, shares, ratio)
values ('99993', '2026-03-31', 'S100TEST', 1, 'RLS 太郎', 1000, 0.1)
on conflict do nothing;

-- authenticated は読めるが、書けない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from shareholders where doc_id = 'S100TEST';
  if n <> 1 then raise exception 'authenticated が shareholders を読めない'; end if;

  begin
    insert into shareholders (code, as_of, doc_id, holder_name)
    values ('99993', '2026-03-31', 'S100NG', 'NG');
    raise exception 'authenticated が shareholders に書き込めてしまう';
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
    perform 1 from shareholders;
    raise exception 'anon が shareholders を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 後始末
delete from shareholders where doc_id = 'S100TEST';
delete from stocks where code = '99993';
