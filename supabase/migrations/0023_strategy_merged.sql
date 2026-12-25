-- 合流戦略（strategy = 'merged'）を、条件セット、候補、過去検証に保存できるようにする。
-- strategy の check 制約を kiyohara、endo、merged の 3 つに広げる。既存の行・データは変えない。
-- 何度実行しても失敗しない（drop constraint if exists のあとに足す）。
-- 有効な版は 1 つだけの部分ユニーク索引（screening_conditions_one_active_key）は (user_id, strategy) なので、そのまま merged にも効く。
alter table screening_conditions drop constraint if exists screening_conditions_strategy_check;
alter table screening_conditions add constraint screening_conditions_strategy_check
  check (strategy in ('kiyohara', 'endo', 'merged'));

alter table candidates drop constraint if exists candidates_strategy_check;
alter table candidates add constraint candidates_strategy_check
  check (strategy in ('kiyohara', 'endo', 'merged'));

alter table backtests drop constraint if exists backtests_strategy_check;
alter table backtests add constraint backtests_strategy_check
  check (strategy in ('kiyohara', 'endo', 'merged'));
