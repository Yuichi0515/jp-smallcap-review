-- 株式分割・併合の記録（J-Quants の日足の AdjFactor が 1 以外の日だけ）。
-- 日足（daily_prices）は調整前のまま残し、指標を計算するときにこの係数で株数・配当・株価・出来高の基準をそろえる。
-- 市場データなので、ログイン済みユーザーは読むだけ。書くのはバッチ（service_role）だけ。既存のデータは変えない。
create table stock_splits (
  code text not null references stocks(code),
  ex_date date not null, -- 権利落ち日。この日の株価から新しい基準になる
  factor numeric not null check (factor > 0), -- 1:2 の分割なら 0.5、10 株を 1 株にする併合なら 10
  primary key (code, ex_date)
);

alter table stock_splits enable row level security;
create policy stock_splits_select on stock_splits
  for select to authenticated using (true);

grant select, insert, update, delete on stock_splits to service_role;
grant select on stock_splits to authenticated;
