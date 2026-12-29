-- 0025 で追加した analysis_templates と、analysis_reports の framework = 'merged' のテスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。

-- 準備（postgres ロール）: B のテンプレートを 1 件入れる
insert into stocks (code, name) values ('99994', 'RLS テスト') on conflict do nothing;
insert into analysis_templates (user_id, framework, version, body, is_active)
values ('00000000-0000-0000-0000-00000000000b', 'merged', 1, 'B のテンプレート', true);

-- (1) A は merged のレポートを保存できる
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
begin
  insert into analysis_reports (code, framework, verdict, body)
  values ('99994', 'merged', 'watch', 'A の合流レポート');
end $$;
rollback;

-- (2) A は自分のテンプレートを読み書きでき、B のものは見えず、更新も削除もできない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  insert into analysis_templates (framework, version, body) values ('kiyohara', 1, 'A のテンプレート');
  select count(*) into n from analysis_templates;
  if n <> 1 then raise exception 'A から見えるテンプレートが 1 件ではない: %', n; end if;
  update analysis_templates set body = '更新後' where framework = 'kiyohara';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'A が自分のテンプレートを更新できない'; end if;
  delete from analysis_templates where framework = 'kiyohara';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'A が自分のテンプレートを削除できない'; end if;

  update analysis_templates set body = 'x' where body = 'B のテンプレート';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B のテンプレートを % 件更新できた', n; end if;
  delete from analysis_templates where body = 'B のテンプレート';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B のテンプレートを % 件削除できた', n; end if;

  begin
    insert into analysis_templates (user_id, framework, version, body)
    values ('00000000-0000-0000-0000-00000000000b', 'endo', 1, 'なりすまし');
    raise exception 'A が B の user_id でテンプレートを書けてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- (3) 有効な版は (user_id, framework) ごとに 1 つだけ。check も効く
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
begin
  insert into analysis_templates (framework, version, body, is_active) values ('endo', 1, 'v1', true);
  insert into analysis_templates (framework, version, body, is_active) values ('endo', 2, 'v2', false);
  insert into analysis_templates (framework, version, body, is_active) values ('merged', 1, 'm1', true);
  begin
    insert into analysis_templates (framework, version, body, is_active) values ('endo', 3, 'v3', true);
    raise exception '有効な版を 2 つ作れてしまう';
  exception when unique_violation then null;
  end;
  begin
    insert into analysis_templates (framework, version, body) values ('endo', 1, 'dup');
    raise exception '同じ版を 2 つ作れてしまう';
  exception when unique_violation then null;
  end;
  begin
    insert into analysis_templates (framework, version, body) values ('other', 9, 'x');
    raise exception 'framework の check が効いていない';
  exception when check_violation then null;
  end;
  begin
    insert into analysis_templates (framework, version, body) values ('endo', 0, 'x');
    raise exception 'version の check が効いていない';
  exception when check_violation then null;
  end;
  begin
    insert into analysis_templates (framework, version, body) values ('endo', 9, '');
    raise exception '空の本文を保存できてしまう';
  exception when check_violation then null;
  end;
end $$;
rollback;

-- (4) anon は読めない
begin;
set local role anon;
do $$
begin
  begin
    perform 1 from analysis_templates;
    raise exception 'anon が analysis_templates を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 後始末
delete from analysis_templates where user_id = '00000000-0000-0000-0000-00000000000b';
delete from stocks where code = '99994';
