-- 0009 で追加した balance_details のアクセス制御のテスト。

-- 準備: 銘柄と 1 件の行を入れる（postgres ロール）
insert into stocks (code, name) values ('99980', 'テスト（balance_details）') on conflict do nothing;
insert into balance_details (code, period_end, doc_id, doc_type_code, consolidated)
values ('99980', '2026-03-31', 'S100BAL', '120', true) on conflict do nothing;

-- authenticated は読めるが、書けない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from balance_details where code = '99980';
  if n <> 1 then raise exception 'authenticated が balance_details を読めない'; end if;

  begin
    insert into balance_details (code, period_end, doc_id, doc_type_code, consolidated)
    values ('99980', '2025-03-31', 'S100NG', '120', true);
    raise exception 'authenticated が balance_details に書き込めてしまう';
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
    perform 1 from balance_details;
    raise exception 'anon が balance_details を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
