-- 合流戦略の将来性のうち、数字で自動判定できない 2 つの確認項目を、仮説ごとに残す。
-- graduates = 高学歴の新卒社員がいる、product = みんなが欲しいと思う商品を提供している。
-- 本人だけが読み書きできる。自分の仮説以外の hypothesis_id では書けない。
create table hypothesis_growth_checks (
  hypothesis_id uuid primary key references hypotheses(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  graduates text not null default 'unknown' check (graduates in ('yes', 'no', 'unknown')),
  product text not null default 'unknown' check (product in ('yes', 'no', 'unknown')),
  note text check (char_length(note) <= 500),
  updated_at timestamptz not null default now()
);

alter table hypothesis_growth_checks enable row level security;
create policy hypothesis_growth_checks_owner on hypothesis_growth_checks
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from hypotheses h where h.id = hypothesis_id and h.user_id = auth.uid()
    )
  );

grant select, insert, update, delete on hypothesis_growth_checks to authenticated;
grant select, insert, update, delete on hypothesis_growth_checks to service_role;
