-- 自分で候補に足した会社。毎日の選定（candidates）とは別に持ち、過去検証や成績の集計には混ぜない。
create table manual_candidates (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null references stocks(code),
  created_at timestamptz not null default now(),
  primary key (user_id, code)
);
alter table manual_candidates enable row level security;
create policy manual_candidates_owner on manual_candidates for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on manual_candidates to authenticated, service_role;

-- 会社を、証券コード（4 桁か 5 桁）か会社名の一部で探す。全角と半角、大文字と小文字、空白の違いは無視する。
-- ETF など会社でないもの（市場が「その他」）と、銘柄一覧の更新が止まった会社（上場廃止）は出さない。
create function search_companies(q text) returns table (code text, name text, market text)
language sql stable set search_path = public as $$
  with w as (select regexp_replace(lower(normalize(q, NFKC)), '\s', '', 'g') as t),
  c as (
    select s.code, s.name, s.market, w.t,
      regexp_replace(lower(normalize(s.name, NFKC)), '\s', '', 'g') as n
    from stocks s cross join w
    where w.t <> '' and s.market is distinct from 'その他'
      and s.updated_at >= (select max(updated_at) from stocks) - interval '30 days'
  )
  select c.code, c.name, c.market from c
  where lower(c.code) in (c.t, c.t || '0') or strpos(c.n, c.t) > 0
  order by lower(c.code) in (c.t, c.t || '0') desc, c.n = c.t desc, strpos(c.n, c.t) = 1 desc, length(c.n), c.code
  limit 10
$$;
revoke execute on function search_companies(text) from public, anon;
grant execute on function search_companies(text) to authenticated, service_role;
