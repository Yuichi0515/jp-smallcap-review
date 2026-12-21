-- 0021 で追加した backtests のアクセス制御と、通知設定の type backtest_done のテスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。

-- 準備（postgres ロール）。B の行を 1 件入れておく
insert into backtests (user_id, strategy, train_from, train_to, test_from, test_to) values
  ('00000000-0000-0000-0000-00000000000b', 'kiyohara', '2020-01-01', '2022-12-31', '2023-01-01', '2024-12-31');

-- A は自分の依頼を入れて読め、B の行は見えない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  insert into backtests (strategy, params, train_from, train_to, test_from, test_to)
  values ('endo', '{"per_max": 15}', '2020-01-01', '2022-12-31', '2023-01-01', '2024-12-31');
  select count(*) into n from backtests where strategy = 'endo';
  if n <> 1 then raise exception 'A が自分の依頼を読めない（% 件）', n; end if;
  select count(*) into n from backtests where user_id = '00000000-0000-0000-0000-00000000000b';
  if n <> 0 then raise exception 'A から B の backtests が見える'; end if;

  -- status を done で insert できない
  begin
    insert into backtests (strategy, status, train_from, train_to, test_from, test_to)
    values ('endo', 'done', '2020-01-01', '2022-12-31', '2023-01-01', '2024-12-31');
    raise exception 'status = done で insert できてしまう';
  exception when insufficient_privilege or check_violation then null;
  end;

  -- 他人の user_id では入れられない
  begin
    insert into backtests (user_id, strategy, train_from, train_to, test_from, test_to)
    values ('00000000-0000-0000-0000-00000000000b', 'endo', '2020-01-01', '2022-12-31', '2023-01-01', '2024-12-31');
    raise exception 'B の user_id で insert できてしまう';
  exception when insufficient_privilege or check_violation then null;
  end;

  -- 期間の check 制約
  begin
    insert into backtests (strategy, train_from, train_to, test_from, test_to)
    values ('endo', '2022-12-31', '2020-01-01', '2023-01-01', '2024-12-31');
    raise exception 'train_from > train_to が拒否されていない';
  exception when check_violation then null;
  end;

  -- update は効かない（権限が無い）
  begin
    update backtests set status = 'done' where strategy = 'endo';
    raise exception 'authenticated が backtests を update できてしまう';
  exception when insufficient_privilege then null;
  end;
  -- delete もできない
  begin
    delete from backtests where strategy = 'endo';
    raise exception 'authenticated が backtests を delete できてしまう';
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
    perform 1 from backtests;
    raise exception 'anon が backtests を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 通知設定の type backtest_done を保存できる
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  insert into notification_rules (type, priority) values ('backtest_done', 'low');
  select count(*) into n from notification_rules where type = 'backtest_done';
  if n <> 1 then raise exception 'backtest_done の設定を保存できていない'; end if;
  -- 0019 の種類もそのまま使える
  insert into notification_rules (type, priority) values ('hypothesis_check', 'mid');
  begin
    insert into notification_rules (type, priority) values ('foo', 'high');
    raise exception '知らない種類が check 制約で拒否されていない';
  exception when check_violation then null;
  end;
end $$;
rollback;

-- 後始末
delete from backtests where user_id = '00000000-0000-0000-0000-00000000000b';
