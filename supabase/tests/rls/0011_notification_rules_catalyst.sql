-- 0014 で足したカタリスト通知の種類のテスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。

-- 準備: B の設定を入れる（postgres ロール）
insert into notification_rules (user_id, type, priority)
values ('00000000-0000-0000-0000-00000000000b', 'catalyst_activist', 'low');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int; p text;
begin
  -- 自分の catalyst_activist の設定を保存できる
  insert into notification_rules (type, priority, enabled) values ('catalyst_activist', 'mid', false);
  insert into notification_rules (type, priority) values ('catalyst_kiyohara_realistic', 'mid');
  select priority into p from notification_rules where type = 'catalyst_activist';
  if p is distinct from 'mid' then
    raise exception '自分の catalyst_activist の設定を保存できていない';
  end if;

  -- 他人の設定は読めない（B の low は見えず、自分の 1 件だけ）
  select count(*) into n from notification_rules where type = 'catalyst_activist';
  if n <> 1 then
    raise exception '他人の catalyst_activist の設定が見えている: %', n;
  end if;

  -- 既存の種類は引き続き保存できる
  insert into notification_rules (type, priority) values ('stop_loss', 'high');

  -- 知らない種類は拒否される
  begin
    insert into notification_rules (type, priority) values ('foo', 'high');
    raise exception '知らない種類が check 制約で拒否されていない';
  exception when check_violation then null;
  end;
end $$;
rollback;
