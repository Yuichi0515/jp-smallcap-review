-- 0019 で追加した hypothesis_checks のアクセス制御と、通知設定の type hypothesis_check のテスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。

-- 準備（postgres ロール）
insert into stocks (code, name) values ('99995', 'RLS テスト') on conflict do nothing;
insert into hypotheses (id, user_id, code, body) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', '99995', 'A の仮説'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000b', '99995', 'B の仮説');
insert into hypothesis_checks (user_id, hypothesis_id, code, disclosed_date, verdict, reasons) values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', '99995', '2026-12-01', 'on_track', '[]'),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', '99995', '2026-12-01', 'warning', '["営業減益 -1.0%"]');

-- A は自分の行だけ読め、書けない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from hypothesis_checks where code = '99995';
  if n <> 1 then raise exception 'A から見える hypothesis_checks が % 件（1 件のはず）', n; end if;
  select count(*) into n from hypothesis_checks
    where user_id = '00000000-0000-0000-0000-00000000000b';
  if n <> 0 then raise exception 'A から B の hypothesis_checks が見える'; end if;

  begin
    insert into hypothesis_checks (hypothesis_id, code, disclosed_date, verdict)
    values ('00000000-0000-0000-0000-0000000000a1', '99995', '2026-12-02', 'on_track');
    raise exception 'authenticated が hypothesis_checks に書き込めてしまう';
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
    perform 1 from hypothesis_checks;
    raise exception 'anon が hypothesis_checks を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 通知設定の type hypothesis_check を保存できる
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  insert into notification_rules (type, priority) values ('hypothesis_check', 'mid');
  select count(*) into n from notification_rules where type = 'hypothesis_check';
  if n <> 1 then raise exception 'hypothesis_check の設定を保存できていない'; end if;
  begin
    insert into notification_rules (type, priority) values ('foo', 'high');
    raise exception '知らない種類が check 制約で拒否されていない';
  exception when check_violation then null;
  end;
end $$;
rollback;

-- 後始末
delete from hypothesis_checks where code = '99995';
delete from hypotheses where code = '99995';
delete from stocks where code = '99995';
