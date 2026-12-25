-- 0023 で広げた strategy の check 制約（merged）と、RLS のテスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。

-- 準備（postgres ロール）。B の merged の行を入れておく
insert into stocks (code, name) values ('9998', '合流テスト');
insert into screening_conditions (user_id, strategy, version, params, is_active) values
  ('00000000-0000-0000-0000-00000000000b', 'merged', 1, '{}', true);
insert into candidates (user_id, run_date, code, strategy) values
  ('00000000-0000-0000-0000-00000000000b', '2024-01-04', '9998', 'merged');
insert into backtests (user_id, strategy, train_from, train_to, test_from, test_to) values
  ('00000000-0000-0000-0000-00000000000b', 'merged', '2020-01-01', '2022-12-31', '2023-01-01', '2024-12-31');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  -- 本人が merged を 3 つのテーブルに保存できる
  insert into screening_conditions (strategy, version, params, is_active)
  values ('merged', 1, '{}', true);
  insert into candidates (run_date, code, strategy) values ('2024-01-04', '9998', 'merged');
  insert into backtests (strategy, train_from, train_to, test_from, test_to)
  values ('merged', '2020-01-01', '2022-12-31', '2023-01-01', '2024-12-31');
  select count(*) into n from screening_conditions where strategy = 'merged';
  if n <> 1 then raise exception 'A が merged の条件を読めない（% 件）', n; end if;
  select count(*) into n from candidates where strategy = 'merged';
  if n <> 1 then raise exception 'A が merged の候補を読めない（% 件）', n; end if;
  select count(*) into n from backtests where strategy = 'merged';
  if n <> 1 then raise exception 'A が merged の過去検証を読めない（% 件）', n; end if;

  -- other は check 制約のエラー
  begin
    insert into screening_conditions (strategy, version, params) values ('other', 2, '{}');
    raise exception 'screening_conditions に other が入ってしまう';
  exception when check_violation then null;
  end;
  begin
    insert into candidates (run_date, code, strategy) values ('2024-01-05', '9998', 'other');
    raise exception 'candidates に other が入ってしまう';
  exception when check_violation then null;
  end;
  begin
    insert into backtests (strategy, train_from, train_to, test_from, test_to)
    values ('other', '2020-01-01', '2022-12-31', '2023-01-01', '2024-12-31');
    raise exception 'backtests に other が入ってしまう';
  exception when check_violation then null;
  end;

  -- 同じユーザーの merged で有効な版は 2 つ作れない
  begin
    insert into screening_conditions (strategy, version, params, is_active)
    values ('merged', 2, '{}', true);
    raise exception 'merged の有効な版を 2 つ作れてしまう';
  exception when unique_violation then null;
  end;

  -- B の merged の行は読めない
  select count(*) into n from screening_conditions where user_id = '00000000-0000-0000-0000-00000000000b';
  if n <> 0 then raise exception 'A から B の merged の条件が見える'; end if;
  select count(*) into n from candidates where user_id = '00000000-0000-0000-0000-00000000000b';
  if n <> 0 then raise exception 'A から B の merged の候補が見える'; end if;
  select count(*) into n from backtests where user_id = '00000000-0000-0000-0000-00000000000b';
  if n <> 0 then raise exception 'A から B の merged の過去検証が見える'; end if;
end $$;
rollback;

-- 後始末
delete from backtests where user_id = '00000000-0000-0000-0000-00000000000b';
delete from candidates where user_id = '00000000-0000-0000-0000-00000000000b';
delete from screening_conditions where user_id = '00000000-0000-0000-0000-00000000000b';
delete from stocks where code = '9998';
