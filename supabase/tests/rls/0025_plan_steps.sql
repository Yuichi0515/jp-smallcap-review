-- 0030 の plan_steps のアクセス制御と、株式分割の反映のテスト。ユーザー A = ...0a、B = ...0b。
insert into stocks (code, name) values ('99280', 'テスト分割');
insert into plans (id, user_id, code, entry_price, budget_jpy, status, entry_price_date, target_price_date) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', '99280', 2000, 200000, 'planned', '2026-08-31', '2026-08-31'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000b', '99280', 2000, 200000, 'planned', '2026-08-31', '2026-08-31');
insert into plan_steps (user_id, plan_id, position, when_kind, price, max_price, price_date, qty, order_kind, valid_until, status) values
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', 1, 'now', 2000, 2100, '2026-08-31', 50, 'market', '2026-09-14', 'done'),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', 2, 'price_below', 1800, 2100, '2026-08-31', 50, 'market', '2026-09-14', 'waiting'),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', 3, 'price_below', 450, 525, '2026-09-02', 200, 'limit', '2026-09-14', 'waiting');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  insert into plan_steps (plan_id, position, when_kind, price, max_price, qty, order_kind, valid_until)
  values ('00000000-0000-0000-0000-0000000000a1', 1, 'now', 2000, 2100, 50, 'market', '2026-09-14');
  select count(*) into n from plan_steps;
  if n <> 1 then raise exception '自分の段階だけが見えるはず: %', n; end if;
  update plan_steps set status = 'cancelled' where plan_id = '00000000-0000-0000-0000-0000000000b1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B の段階を更新できてしまう'; end if;
  begin
    insert into plan_steps (plan_id, position, when_kind, price, max_price, qty, order_kind, valid_until)
    values ('00000000-0000-0000-0000-0000000000b1', 4, 'now', 2000, 2100, 50, 'market', '2026-09-14');
    raise exception 'A が B の計画に段階を足せてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 分割は、権利落ち日より前に決めた、これから買う段階だけに 1 回反映する
insert into stock_splits (code, ex_date, factor) values ('99280', '2026-09-02', 0.25);
do $$
declare got text;
begin
  perform apply_stock_splits();
  perform apply_stock_splits();
  select string_agg(concat_ws('/', trim_scale(price), trim_scale(max_price), qty), ' ' order by position) into got
    from plan_steps where plan_id = '00000000-0000-0000-0000-0000000000b1';
  if got <> '2000/2100/50 450/525/200 450/525/200' then raise exception '分割の反映: %', got; end if;
end $$;

delete from notifications where code = '99280';
delete from plans where code = '99280';
delete from stock_splits where code = '99280';
delete from stocks where code = '99280';
