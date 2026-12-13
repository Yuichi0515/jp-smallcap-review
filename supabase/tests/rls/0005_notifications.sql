-- 0006 で追加した notification_rules と notifications の列のテスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。

-- 準備: 市場データと、B の行・A の通知を入れる（postgres ロール）
insert into stocks (code, name) values ('99993', 'テスト') on conflict do nothing;
insert into notification_rules (user_id, type, priority)
values ('00000000-0000-0000-0000-00000000000b', 'stop_loss', 'high');
insert into notifications (user_id, type, title, code, priority, detail, notify_date, sent_at)
values ('00000000-0000-0000-0000-00000000000a', 'stop_loss', 'テスト通知', '99993', 'high', '{"k":1}', '2026-08-07', now());

-- (1) type と priority の check、(2) (user_id, type) の一意制約、既定値
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare e boolean; p jsonb;
begin
  begin
    insert into notification_rules (type, priority) values ('unknown', 'high');
    raise exception 'type の check が効いていない';
  exception when check_violation then null;
  end;

  begin
    insert into notification_rules (type, priority) values ('target', 'urgent');
    raise exception 'priority の check が効いていない';
  exception when check_violation then null;
  end;

  insert into notification_rules (type, priority) values ('target', 'mid');
  select enabled, params into e, p from notification_rules where type = 'target';
  if e is distinct from true or p is distinct from '{}'::jsonb then
    raise exception 'enabled / params の既定値が違う';
  end if;

  begin
    insert into notification_rules (type, priority) values ('target', 'low');
    raise exception '(user_id, type) の一意制約が効いていない';
  exception when unique_violation then null;
  end;
end $$;
rollback;

-- (3) 他人の notification_rules は見えず、更新も 0 件
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from notification_rules;
  if n <> 0 then raise exception 'A から B の notification_rules が % 件見える', n; end if;
  update notification_rules set enabled = false where type = 'stop_loss';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B の notification_rules を % 件更新できた', n; end if;
end $$;
rollback;

-- (4) 自分の notifications の read_at を更新でき、新しい列を読める
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare r record;
begin
  update notifications set read_at = now() where code = '99993';
  select code, priority, detail, notify_date, sent_at, read_at into r from notifications where code = '99993';
  if r.code is distinct from '99993' or r.priority is distinct from 'high'
     or r.detail is distinct from '{"k":1}'::jsonb or r.notify_date is distinct from '2026-08-07'::date
     or r.sent_at is null or r.read_at is null then
    raise exception '自分の notifications の列を読み書きできない';
  end if;
  begin
    update notifications set priority = 'urgent' where code = '99993';
    raise exception 'notifications.priority の check が効いていない';
  exception when check_violation then null;
  end;
end $$;
rollback;

-- (5) anon には notification_rules の権限がなく、service_role にはある
do $$
begin
  if has_table_privilege('anon', 'notification_rules', 'select') then
    raise exception 'anon に notification_rules の権限がある';
  end if;
  if not has_table_privilege('service_role', 'notification_rules', 'delete') then
    raise exception 'service_role に notification_rules の権限がない';
  end if;
end $$;

delete from notifications where code = '99993';
delete from notification_rules where user_id = '00000000-0000-0000-0000-00000000000b';
delete from stocks where code = '99993';
