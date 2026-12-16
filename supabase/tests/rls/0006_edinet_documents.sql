-- 0008 で追加した edinet_documents と edinet_codes のアクセス制御のテスト。

-- 準備: 1 件ずつ入れる（postgres ロール）
insert into edinet_documents (doc_id, doc_type_code, file_date)
values ('S100TEST', '120', '2026-12-15') on conflict do nothing;
insert into edinet_codes (edinet_code, code) values ('E99999', '99990') on conflict do nothing;

-- authenticated は読めるが、書けない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from edinet_documents where doc_id = 'S100TEST';
  if n <> 1 then raise exception 'authenticated が edinet_documents を読めない'; end if;
  select count(*) into n from edinet_codes where edinet_code = 'E99999';
  if n <> 1 then raise exception 'authenticated が edinet_codes を読めない'; end if;

  begin
    insert into edinet_documents (doc_id, doc_type_code, file_date)
    values ('S100NG', '120', '2026-12-15');
    raise exception 'authenticated が edinet_documents に書き込めてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into edinet_codes (edinet_code, code) values ('E00000', '99990');
    raise exception 'authenticated が edinet_codes に書き込めてしまう';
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
    perform 1 from edinet_documents;
    raise exception 'anon が edinet_documents を読めてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from edinet_codes;
    raise exception 'anon が edinet_codes を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
