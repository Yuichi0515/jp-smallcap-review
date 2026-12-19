-- 0016 で足した catalyst_tob の種類のテスト。ユーザー A = ...0a。
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare p text;
begin
  insert into notification_rules (type, priority) values ('catalyst_tob', 'mid');
  select priority into p from notification_rules where type = 'catalyst_tob';
  if p is distinct from 'mid' then
    raise exception '自分の catalyst_tob の設定を保存できていない';
  end if;
  -- 知らない種類は拒否される
  begin
    insert into notification_rules (type, priority) values ('foo', 'high');
    raise exception '知らない種類が check 制約で拒否されていない';
  exception when check_violation then null;
  end;
end $$;
rollback;
