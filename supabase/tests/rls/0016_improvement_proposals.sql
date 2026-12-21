-- 0020 で拡張した improvement_proposals のアクセス制御のテスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。

-- 準備（postgres ロール）: B の提案を 1 件入れる
insert into improvement_proposals (user_id, target, body, period_month)
values ('00000000-0000-0000-0000-00000000000b', 'screening', 'B の提案', '2026-12');

-- (1) A は自分の提案を書いて決められ、B の提案は見えず、更新も削除もできない
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int; s text;
begin
  insert into improvement_proposals (target, body, period_month)
  values ('analysis', 'A の提案', '2026-12');
  select count(*) into n from improvement_proposals;
  if n <> 1 then raise exception 'A から見える提案が 1 件ではない: %', n; end if;

  update improvement_proposals
     set status = 'adopted', decision_note = '理由', decided_at = now()
   where body = 'A の提案';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'A が自分の提案を更新できない'; end if;
  select status into s from improvement_proposals where body = 'A の提案';
  if s <> 'adopted' then raise exception '状態が保存されていない: %', s; end if;

  update improvement_proposals set status = 'rejected' where body = 'B の提案';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B の提案を % 件更新できた', n; end if;
  delete from improvement_proposals where body = 'B の提案';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B の提案を % 件削除できた', n; end if;

  begin
    insert into improvement_proposals (user_id, target, body)
    values ('00000000-0000-0000-0000-00000000000b', 'screening', 'なりすまし');
    raise exception 'A が B の user_id で提案を書けてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- (2) 月の形の check
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
begin
  begin
    insert into improvement_proposals (target, body, period_month) values ('screening', 'x', '2026-13');
    raise exception '不正な月を保存できてしまう';
  exception when check_violation then null;
  end;
end $$;
rollback;

-- 後始末
delete from improvement_proposals where body in ('B の提案', 'A の提案');
