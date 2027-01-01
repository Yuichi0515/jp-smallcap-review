-- 0031 の manual_candidates のアクセス制御と、search_companies のテスト。ユーザー A = ...0a、B = ...0b。
insert into stocks (code, name, market, updated_at) values
  ('991A0', 'ＶＲテスト　Ｓｏｌｕｔｉｏｎ', 'グロース', now()),
  ('99310', 'テスト商事', 'スタンダード', now()),
  ('99320', 'テスト商事ＥＴＦ', 'その他', now()),
  ('99330', 'テスト商事旧社', 'スタンダード', now() - interval '60 days');
insert into manual_candidates (user_id, code) values ('00000000-0000-0000-0000-00000000000b', '99310');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int; got text;
begin
  insert into manual_candidates (code) values ('99310');
  select count(*) into n from manual_candidates;
  if n <> 1 then raise exception '自分が足した会社だけが見えるはず: %', n; end if;
  delete from manual_candidates where user_id = '00000000-0000-0000-0000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B の会社を外せてしまう'; end if;
  begin
    insert into manual_candidates (user_id, code) values ('00000000-0000-0000-0000-00000000000b', '991A0');
    raise exception 'A が B の会社を足せてしまう';
  exception when insufficient_privilege then null;
  end;

  select string_agg(s.code, ',') into got from search_companies('テスト商事') s;
  if got is distinct from '99310' then raise exception '会社名で探す（ETF と上場廃止は除く）: %', got; end if;
  select string_agg(s.code, ',') into got from search_companies('vrテスト sol') s;
  if got is distinct from '991A0' then raise exception '全角と半角、大文字と小文字: %', got; end if;
  select string_agg(s.code, ',') into got from search_companies('９９１a') s;
  if got is distinct from '991A0' then raise exception '4 桁のコードで探す: %', got; end if;
  select count(*) into n from search_companies('　') s;
  if n <> 0 then raise exception '空白だけなら 0 件: %', n; end if;
  select count(*) into n from search_companies('%') s;
  if n <> 0 then raise exception '記号は文字として探す: %', n; end if;
end $$;
rollback;

begin;
set local role anon;
do $$
begin
  perform * from search_companies('テスト');
  raise exception 'ログインしていない人が探せてしまう';
exception when insufficient_privilege then null;
end $$;
rollback;

delete from manual_candidates where code = '99310';
delete from stocks where code in ('991A0', '99310', '99320', '99330');
