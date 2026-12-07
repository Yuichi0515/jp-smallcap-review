-- M0 のテーブルの RLS テスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。失敗すると例外で止まる。

-- 1. public のテーブルはすべて RLS が有効（新しいテーブルの付け忘れを防ぐ）
do $$
declare missing text;
begin
  select string_agg(relname, ', ') into missing
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if missing is not null then
    raise exception 'RLS が無効なテーブル: %', missing;
  end if;
end $$;

-- 2. 未ログイン（anon）はユーザーのデータも市場データも読めない
begin;
set local role anon;
do $$
begin
  begin
    perform 1 from screening_conditions;
    raise exception 'anon が screening_conditions を読めてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from stocks;
    raise exception 'anon が stocks を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 3. A が自分の条件を作る
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into screening_conditions (strategy, version, params) values ('kiyohara', 1, '{}');
commit;

-- 4. B からは A の行が見えず、書き換えも削除もできない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
declare n int;
begin
  select count(*) into n from screening_conditions;
  if n <> 0 then raise exception 'B から A の条件が % 件見える', n; end if;

  update screening_conditions set note = 'x';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'B が A の条件を書き換えられる'; end if;

  delete from screening_conditions;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'B が A の条件を削除できる'; end if;
end $$;
rollback;

-- 5. B は A になりすまして行を作れない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
begin
  begin
    insert into hypotheses (user_id, code, body)
    values ('00000000-0000-0000-0000-00000000000a', '0000', 'x');
    raise exception 'B が A の行を作れてしまう';
  exception
    when insufficient_privilege then null;  -- RLS 違反
    when foreign_key_violation then raise exception 'RLS より先に外部キーで止まった（テストの前提が崩れている）';
  end;
end $$;
rollback;

-- 6. ログイン済みでも市場データは書き込めない（読み取りのみ）
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
begin
  begin
    insert into stocks (code, name) values ('9999', 'x');
    raise exception 'authenticated が stocks に書き込めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 7. A は自分の条件を読める
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from screening_conditions;
  if n <> 1 then raise exception 'A から自分の条件が見えない（% 件）', n; end if;
end $$;
rollback;

-- 8. バッチ（service_role）は市場データを書き込める
begin;
set local role service_role;
insert into stocks (code, name) values ('9999', 'テスト');
rollback;
