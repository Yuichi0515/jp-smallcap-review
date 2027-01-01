-- 仮説の 6 項目を保存する。「なぜ有望か」は今の body に入れ、残りの 5 項目を足す。
--   * win_checks / lose_checks: 数字で判定できる条件の配列。[{"metric","op","value"}]
--       metric: price（円）、op_growth と sales_growth（10% なら 0.1）。op: >= か <=
--       price は created_at の時点の株数の基準。後で判定するときは、その後の株式分割を反映する
--   * ai_draft: AI の元の案。人間が直した結果と後で比べるために残す
-- どれも任意。テーブル全体への grant と RLS（0001、0002）が、足した列にも効く。
create function is_hypothesis_checks(c jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(c) is distinct from 'array' then false else
    jsonb_array_length(c) <= 3 and not exists (
      select 1 from jsonb_array_elements(c) e
      where coalesce(e->>'metric', '') not in ('price', 'op_growth', 'sales_growth')
        or coalesce(e->>'op', '') not in ('>=', '<=')
        or jsonb_typeof(e->'value') is distinct from 'number'
    ) end
$$;

alter table hypotheses
  add column catalyst text check (char_length(catalyst) <= 1000),
  add column judge_on date,
  add column win_condition text check (char_length(win_condition) <= 1000),
  add column lose_condition text check (char_length(lose_condition) <= 1000),
  add column biggest_worry text check (char_length(biggest_worry) <= 1000),
  add column win_checks jsonb not null default '[]'::jsonb check (is_hypothesis_checks(win_checks)),
  add column lose_checks jsonb not null default '[]'::jsonb check (is_hypothesis_checks(lose_checks)),
  add column ai_draft jsonb;
