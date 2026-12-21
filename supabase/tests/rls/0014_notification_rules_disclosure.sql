-- 0018 で足した disclosure_earnings、disclosure_large_holding の種類のテスト。ユーザー A = ...0a。
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  insert into notification_rules (type, priority) values ('disclosure_earnings', 'mid');
  insert into notification_rules (type, priority) values ('disclosure_large_holding', 'mid');
  select count(*) into n from notification_rules
    where type in ('disclosure_earnings', 'disclosure_large_holding');
  if n <> 2 then
    raise exception '適時開示の 2 種類の設定を保存できていない（% 件）', n;
  end if;
  -- 知らない種類は拒否される
  begin
    insert into notification_rules (type, priority) values ('foo', 'high');
    raise exception '知らない種類が check 制約で拒否されていない';
  exception when check_violation then null;
  end;
end $$;
rollback;
