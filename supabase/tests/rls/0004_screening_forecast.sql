-- 0005 で追加した列と一意制約のテスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。

-- 準備: 市場データと、B の行を入れる（postgres ロール）
insert into stocks (code, name) values ('99992', 'テスト') on conflict do nothing;
insert into forecasts (user_id, code, horizon, due_date, predicted, base_date, base_close, range_low, range_high)
values ('00000000-0000-0000-0000-00000000000b', '99992', '5d', '2026-08-14', '{}', '2026-08-07', 100, 90, 110);
insert into candidates (user_id, run_date, code, strategy, rank)
values ('00000000-0000-0000-0000-00000000000b', '2026-08-07', '99992', 'kiyohara', 1);

-- (1) 自分の forecasts の新しい列を読み書きでき、(3) 見通しの一意制約が効く
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare v numeric; r numeric;
begin
  insert into forecasts (code, horizon, due_date, predicted, base_date, base_close, range_low, range_high)
  values ('99992', '5d', '2026-08-14', '{}', '2026-08-07', 100, 90, 110);
  update forecasts set actual_close = 105, return_pct = 5 where code = '99992';
  select range_high, return_pct into v, r from forecasts where code = '99992';
  if v is distinct from 110 or r is distinct from 5 then
    raise exception '自分の forecasts の新しい列を読み書きできない';
  end if;

  -- 同じ (user_id, code, horizon, base_date) は 2 回入らない
  begin
    insert into forecasts (code, horizon, due_date, predicted, base_date)
    values ('99992', '5d', '2026-08-14', '{}', '2026-08-07');
    raise exception 'forecasts の一意制約が効いていない';
  exception when unique_violation then null;
  end;

  -- 基準日が違えば入る
  insert into forecasts (code, horizon, due_date, predicted, base_date)
  values ('99992', '5d', '2026-08-15', '{}', '2026-08-08');

  -- 自分の candidates の rank を書ける
  insert into candidates (run_date, code, strategy, rank)
  values ('2026-08-07', '99992', 'endo', 3);
end $$;
rollback;

-- (2) 他人の forecasts と candidates は読めない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from forecasts where code = '99992';
  if n <> 0 then raise exception 'A から B の forecasts が % 件見える', n; end if;
  select count(*) into n from candidates where code = '99992';
  if n <> 0 then raise exception 'A から B の candidates が % 件見える', n; end if;
end $$;
rollback;

-- (3) 有効な条件は (user_id, strategy) ごとに 1 つだけ
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
begin
  insert into screening_conditions (strategy, version, params, is_active)
  values ('endo', 101, '{}', true);
  begin
    insert into screening_conditions (strategy, version, params, is_active)
    values ('endo', 102, '{}', true);
    raise exception '有効な条件を 2 つ作れてしまう';
  exception when unique_violation then null;
  end;
  -- 無効な行や、別の戦略の有効な行は作れる
  insert into screening_conditions (strategy, version, params, is_active) values ('endo', 103, '{}', false);
  insert into screening_conditions (strategy, version, params, is_active) values ('kiyohara', 101, '{}', true);
end $$;
rollback;

delete from candidates where code = '99992';
delete from forecasts where code = '99992';
delete from stocks where code = '99992';
