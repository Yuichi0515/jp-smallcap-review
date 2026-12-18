-- 0013 で追加した metrics_edinet_daily のアクセス制御のテスト。

-- 準備（postgres ロール）
insert into stocks (code, name) values ('99994', 'RLS テスト') on conflict do nothing;
insert into metrics_edinet_daily (code, metric_date, nc_realistic)
values ('99994', '2026-12-01', 100)
on conflict do nothing;

-- authenticated は読めるが、書けない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from metrics_edinet_daily where code = '99994';
  if n <> 1 then raise exception 'authenticated が metrics_edinet_daily を読めない'; end if;

  begin
    insert into metrics_edinet_daily (code, metric_date) values ('99994', '2026-12-02');
    raise exception 'authenticated が metrics_edinet_daily に書き込めてしまう';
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
    perform 1 from metrics_edinet_daily;
    raise exception 'anon が metrics_edinet_daily を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 後始末
delete from metrics_edinet_daily where code = '99994';
delete from stocks where code = '99994';
