-- 株式分割・併合があっても、株価のグラフ、過去検証、保有の損切り判定が正しくなるようにする。
-- 日足（daily_prices）は調整前のまま残す。既存の行は消さない。

-- 1. 今の株数の基準にそろえた日足。その日より後に権利落ちした係数をすべて掛ける。分割が無い日は元の値のまま。
create view adjusted_prices with (security_invoker = true) as
select
  p.code,
  p.trade_date,
  case when s.f is null then p.close else round(p.close * s.f, 4) end as close,
  case when s.f is null then p.volume else round(p.volume / s.f) end as volume
from daily_prices p
left join lateral (
  select exp(sum(ln(factor))) as f
  from stock_splits
  where code = p.code and ex_date > p.trade_date
) s on true;

grant select on adjusted_prices to authenticated, service_role;

-- 2. 取得単価と目標価格が、いつの株数の基準かを残す（日本時間の日付）。
alter table plans
  add column entry_price_date date,
  add column target_price_date date;
update plans set
  entry_price_date = (created_at at time zone 'Asia/Tokyo')::date,
  target_price_date = (created_at at time zone 'Asia/Tokyo')::date;
alter table plans
  alter column entry_price_date set default (now() at time zone 'Asia/Tokyo')::date,
  alter column entry_price_date set not null,
  alter column target_price_date set default (now() at time zone 'Asia/Tokyo')::date,
  alter column target_price_date set not null;

-- 画面や SQL で価格だけを書き換えたら、日付も今日にする
create function plans_touch_price_dates() returns trigger language plpgsql set search_path = public as $$
begin
  if new.entry_price is distinct from old.entry_price and new.entry_price_date = old.entry_price_date then
    new.entry_price_date := (now() at time zone 'Asia/Tokyo')::date;
  end if;
  if new.target_price is distinct from old.target_price and new.target_price_date = old.target_price_date then
    new.target_price_date := (now() at time zone 'Asia/Tokyo')::date;
  end if;
  return new;
end $$;
create trigger plans_touch_price_dates before update on plans
  for each row execute function plans_touch_price_dates();

-- 3. まだ反映していない分割・併合を、保有・監視の計画と、答え合わせ前の短期見通しに 1 回だけ反映する。
--    直した計画には、前後の値を書いた通知を残す。日次バッチが日足の取り込みの直後に呼ぶ。直した計画の数（のべ）を返す。
alter table stock_splits add column applied_at timestamptz;

create function apply_stock_splits() returns integer language plpgsql set search_path = public as $$
declare
  s record;
  p record;
  n integer := 0;
begin
  for s in select * from stock_splits where applied_at is null order by ex_date, code for update loop
    for p in
      select *,
        case when entry_price_date < s.ex_date then round(entry_price * s.factor, 4) else entry_price end as new_entry,
        case when target_price_date < s.ex_date then round(target_price * s.factor, 4) else target_price end as new_target
      from plans
      where code = s.code and status in ('holding', 'planned')
        and ((entry_price is not null and entry_price_date < s.ex_date)
          or (target_price is not null and target_price_date < s.ex_date))
      for update
    loop
      update plans set
        entry_price = p.new_entry,
        target_price = p.new_target,
        entry_price_date = greatest(entry_price_date, s.ex_date),
        target_price_date = greatest(target_price_date, s.ex_date)
      where id = p.id;
      insert into notifications (user_id, type, code, priority, title, body, dedupe_key, notify_date)
      select p.user_id, 'stock_split', s.code, 'mid',
        t.name || '（' || s.code || '）' || case when s.factor < 1 then '株式分割' else '株式併合' end
          || 'に合わせて価格を直しました',
        concat_ws('、',
          case when p.new_entry <> p.entry_price then '取得単価 ' || trim_scale(round(p.entry_price, 1)) || ' 円 → ' || trim_scale(round(p.new_entry, 1)) || ' 円' end,
          case when p.new_target <> p.target_price then '目標価格 ' || trim_scale(round(p.target_price, 1)) || ' 円 → ' || trim_scale(round(p.new_target, 1)) || ' 円' end),
        'stock_split:' || p.id || ':' || s.ex_date, s.ex_date
      from stocks t where t.code = s.code
      on conflict (user_id, dedupe_key) do nothing;
      n := n + 1;
    end loop;
    update forecasts set
      base_close = round(base_close * s.factor, 4),
      range_low = round(range_low * s.factor, 4),
      range_high = round(range_high * s.factor, 4)
    where code = s.code and actual_close is null and base_date < s.ex_date;
    update stock_splits set applied_at = now() where code = s.code and ex_date = s.ex_date;
  end loop;
  return n;
end $$;
revoke execute on function apply_stock_splits() from public;
revoke execute on function apply_stock_splits() from anon, authenticated;
grant execute on function apply_stock_splits() to service_role;
