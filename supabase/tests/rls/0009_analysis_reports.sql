-- 0012 で追加した analysis_reports のアクセス制御のテスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。

-- 準備（postgres ロール）: B のレポートを 1 件入れる
insert into stocks (code, name) values ('99995', 'RLS テスト') on conflict do nothing;
insert into analysis_reports (user_id, code, framework, verdict, body)
values ('00000000-0000-0000-0000-00000000000b', '99995', 'kiyohara', 'watch', 'B のレポート');

-- (1) A は自分のレポートを書けて読め、B のレポートは見えず、更新も削除もできない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int; s jsonb;
begin
  insert into analysis_reports (code, framework, verdict, body)
  values ('99995', 'endo', 'buy_now', 'A のレポート');
  select count(*), max(sources::text)::jsonb into n, s from analysis_reports;
  if n <> 1 then raise exception 'A から見えるレポートが 1 件ではない: %', n; end if;
  if s is distinct from '[]'::jsonb then raise exception 'sources の既定値が違う'; end if;

  update analysis_reports set verdict = 'avoid' where body = 'B のレポート';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B のレポートを % 件更新できた', n; end if;
  delete from analysis_reports where body = 'B のレポート';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B のレポートを % 件削除できた', n; end if;

  begin
    insert into analysis_reports (user_id, code, framework, verdict, body)
    values ('00000000-0000-0000-0000-00000000000b', '99995', 'endo', 'watch', 'なりすまし');
    raise exception 'A が B の user_id でレポートを書けてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- (2) framework と verdict の check、空の本文
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
begin
  begin
    insert into analysis_reports (code, framework, verdict, body) values ('99995', 'other', 'watch', 'x');
    raise exception 'framework の check が効いていない';
  exception when check_violation then null;
  end;
  begin
    insert into analysis_reports (code, framework, verdict, body) values ('99995', 'endo', 'sell', 'x');
    raise exception 'verdict の check が効いていない';
  exception when check_violation then null;
  end;
  begin
    insert into analysis_reports (code, framework, verdict, body) values ('99995', 'endo', 'watch', '');
    raise exception '空の本文を保存できてしまう';
  exception when check_violation then null;
  end;
end $$;
rollback;

-- (3) anon は読めない
begin;
set local role anon;
do $$
begin
  begin
    perform 1 from analysis_reports;
    raise exception 'anon が analysis_reports を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 後始末
delete from analysis_reports where code = '99995';
delete from stocks where code = '99995';
