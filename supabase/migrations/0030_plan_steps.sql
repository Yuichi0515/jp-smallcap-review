-- 段階に分けた購入計画。plans の 1 行（全部買ったときの平均価格と損切りの率）に、段階をひも付ける。
--   * when_kind: now（今すぐ）、price_below（終値が price 以下になったら）、after_earnings（決算を確かめた後）
--   * max_price: 買ってよい上限の値段。終値がこれを超えていたら買わない
--   * price_date: price と max_price が、いつの株数の基準か（日本時間の日付）
--   * status: waiting（これから）、done（買った）、cancelled（取りやめ）
create table plan_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plan_id uuid not null references plans(id) on delete cascade,
  position smallint not null check (position between 1 and 5),
  when_kind text not null check (when_kind in ('now', 'price_below', 'after_earnings')),
  price numeric not null check (price > 0),
  max_price numeric not null check (max_price > 0),
  price_date date not null default (now() at time zone 'Asia/Tokyo')::date,
  qty integer not null check (qty > 0),
  order_kind text not null check (order_kind in ('limit', 'market')),
  valid_until date not null,
  status text not null default 'waiting' check (status in ('waiting', 'done', 'cancelled')),
  created_at timestamptz not null default now(),
  unique (plan_id, position)
);

alter table plan_steps enable row level security;
create policy plan_steps_owner on plan_steps for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from plans p where p.id = plan_id and p.user_id = auth.uid())
  );
grant select, insert, update, delete on plan_steps to authenticated, service_role;

-- 株式分割・併合を計画に反映したとき（apply_stock_splits が applied_at を入れたとき）、これから買う段階も直す
create function apply_split_to_plan_steps() returns trigger language plpgsql set search_path = public as $$
begin
  update plan_steps s set
    price = round(s.price * new.factor, 4),
    max_price = round(s.max_price * new.factor, 4),
    qty = greatest(round(s.qty / new.factor), 1),
    price_date = new.ex_date
  from plans p
  where p.id = s.plan_id and p.code = new.code and s.status = 'waiting' and s.price_date < new.ex_date;
  return null;
end $$;
create trigger stock_splits_plan_steps after update of applied_at on stock_splits
  for each row when (old.applied_at is null and new.applied_at is not null)
  execute function apply_split_to_plan_steps();
