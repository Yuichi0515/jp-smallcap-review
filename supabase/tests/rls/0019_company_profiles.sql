-- 0023 で追加した company_profiles のアクセス制御のテスト。

-- 準備: 銘柄と 1 件の行を入れる（postgres ロール）
insert into stocks (code, name) values ('99979', 'テスト（company_profiles）') on conflict do nothing;
insert into company_profiles (code, period_end, doc_id, submitted_at)
values ('99979', '2026-03-31', 'S100CP1', '2026-06-25 09:00:00+09') on conflict do nothing;

-- ログイン済みユーザーは読めるが、書けない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from company_profiles where code = '99979';
  if n <> 1 then raise exception 'authenticated が company_profiles を読めない（% 件）', n; end if;

  begin
    insert into company_profiles (code, period_end, doc_id, submitted_at)
    values ('99979', '2025-03-31', 'S100NG', '2025-06-25 09:00:00+09');
    raise exception 'authenticated が company_profiles に書き込めてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    update company_profiles set president_name = 'x' where code = '99979';
    raise exception 'authenticated が company_profiles を update できてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from company_profiles where code = '99979';
    raise exception 'authenticated が company_profiles を delete できてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- anon は読めない
begin;
set local role anon;
do $$
begin
  begin
    perform 1 from company_profiles;
    raise exception 'anon が company_profiles を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- service_role は読み書きできる
begin;
set local role service_role;
do $$
declare n int;
begin
  insert into company_profiles (code, period_end, doc_id, submitted_at, listed_on, president_name, founder_active, founder_evidence, average_age)
  values ('99979', '2025-03-31', 'S100CP0', '2025-06-25 09:00:00+09', '2015-12-01', '山田太郎', true, '1998年に当社を創業し代表取締役社長に就任', 38.5);
  update company_profiles set average_age = 39.0 where code = '99979' and period_end = '2025-03-31';
  select count(*) into n from company_profiles where code = '99979';
  if n <> 2 then raise exception 'service_role が company_profiles を読み書きできない（% 件）', n; end if;
end $$;
rollback;

-- 後始末
delete from company_profiles where code = '99979';
delete from stocks where code = '99979';
