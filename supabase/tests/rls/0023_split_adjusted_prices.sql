-- 0028 のテスト。期待値は batch/tests/expected/README.md の「株式分割と併合」の例と同じ。
-- ユーザー A = ...0a、B = ...0b。
insert into stocks (code, name) values ('99280', 'テスト分割'), ('99290', 'テスト併合');
insert into daily_prices (code, trade_date, close, volume) values
  ('99280', '2026-09-01', 2000, 100), ('99280', '2026-09-02', 520, 400), ('99280', '2026-09-03', 270, 800),
  ('99290', '2026-09-01', 50, 1000), ('99290', '2026-09-02', 480, null);
insert into stock_splits (code, ex_date, factor) values
  ('99280', '2026-09-02', 0.25), ('99280', '2026-09-03', 0.5), ('99290', '2026-09-02', 10);
insert into plans (user_id, code, entry_price, target_price, budget_jpy, status, entry_price_date, target_price_date) values
  ('00000000-0000-0000-0000-00000000000a', '99280', 2000, 2400, 200000, 'holding', '2026-08-31', '2026-08-31'),
  ('00000000-0000-0000-0000-00000000000b', '99280', 250, 2400, 200000, 'holding', '2026-09-03', '2026-08-31'),
  ('00000000-0000-0000-0000-00000000000a', '99280', 2000, null, 200000, 'closed', '2026-08-31', '2026-08-31'),
  ('00000000-0000-0000-0000-00000000000a', '99290', 50, null, 200000, 'planned', '2026-08-31', '2026-08-31');
insert into forecasts (user_id, code, horizon, due_date, predicted, base_date, base_close, range_low, range_high, actual_close) values
  ('00000000-0000-0000-0000-00000000000a', '99280', '5d', '2026-09-08', '{}', '2026-09-01', 2000, 1800, 2200, null),
  ('00000000-0000-0000-0000-00000000000a', '99280', '1d', '2026-09-02', '{}', '2026-09-01', 2000, 1800, 2200, 520),
  ('00000000-0000-0000-0000-00000000000a', '99280', '20d', '2026-10-01', '{}', '2026-09-03', 270, 250, 290, null);

do $$
declare got text; n int;
begin
  select string_agg(trim_scale(close) || '/' || coalesce(volume::text, '-'), ' ' order by code, trade_date) into got
    from adjusted_prices where code in ('99280', '99290');
  if got <> '250/800 260/800 270/800 500/100 480/-' then raise exception 'adjusted_prices: %', got; end if;

  set local role service_role;
  select apply_stock_splits() into n;
  if n <> 5 then raise exception '直した計画の数: %', n; end if;
  if apply_stock_splits() <> 0 then raise exception '2 回目も直してしまう'; end if;
  reset role;

  select string_agg(concat_ws('/', status, trim_scale(entry_price), trim_scale(target_price)), ' '
      order by user_id, code, status) into got
    from plans where code in ('99280', '99290');
  if got <> 'closed/2000 holding/250/300 planned/500 holding/250/300' then raise exception 'plans: %', got; end if;

  select string_agg(trim_scale(base_close) || '/' || trim_scale(range_low) || '/' || trim_scale(range_high), ' ' order by horizon) into got
    from forecasts where code = '99280';
  if got <> '2000/1800/2200 270/250/290 250/225/275' then raise exception 'forecasts: %', got; end if;

  select body into got from notifications where code = '99290';
  if got <> '取得単価 50 円 → 500 円' then raise exception '通知: %', got; end if;
  select count(*) into n from notifications where code in ('99280', '99290');
  if n <> 5 then raise exception '通知の数: %', n; end if;

  -- 価格だけを書き換えたら日付も変わる
  update plans set entry_price = 260 where code = '99280' and user_id = '00000000-0000-0000-0000-00000000000a' and status = 'holding';
  select count(*) into n from plans where code = '99280' and entry_price = 260
    and entry_price_date = (now() at time zone 'Asia/Tokyo')::date and target_price_date = '2026-09-03';
  if n <> 1 then raise exception '価格の日付が変わらない'; end if;
end $$;

-- ログイン済みユーザーは調整後の日足を読めるが、反映の関数は呼べない
begin;
set local role authenticated;
do $$
begin
  if (select count(*) from adjusted_prices where code = '99280') <> 3 then
    raise exception 'authenticated が adjusted_prices を読めない';
  end if;
  begin
    perform apply_stock_splits();
    raise exception 'authenticated が apply_stock_splits を呼べてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 後始末
delete from notifications where code in ('99280', '99290');
delete from forecasts where code = '99280';
delete from plans where code in ('99280', '99290');
delete from stock_splits where code in ('99280', '99290');
delete from daily_prices where code in ('99280', '99290');
delete from stocks where code in ('99280', '99290');
