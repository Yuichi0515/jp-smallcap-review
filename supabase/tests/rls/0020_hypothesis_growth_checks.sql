-- 0024 で追加した hypothesis_growth_checks のアクセス制御と check 制約のテスト。
-- ユーザー A = ...0a、ユーザー B = ...0b。

-- 準備（postgres ロール）
insert into stocks (code, name) values ('99994', 'RLS テスト') on conflict do nothing;
insert into hypotheses (id, user_id, code, body) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000a', '99994', 'A の仮説'),
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000b', '99994', 'B の仮説');
insert into hypothesis_growth_checks (hypothesis_id, user_id, graduates) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000b', 'yes');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  -- 自分の仮説には書け、既定値は unknown
  insert into hypothesis_growth_checks (hypothesis_id)
  values ('00000000-0000-0000-0000-0000000000c1');
  select count(*) into n from hypothesis_growth_checks
    where hypothesis_id = '00000000-0000-0000-0000-0000000000c1'
      and graduates = 'unknown' and product = 'unknown';
  if n <> 1 then raise exception '既定値が unknown になっていない'; end if;

  -- B の行は見えない
  select count(*) into n from hypothesis_growth_checks
    where hypothesis_id = '00000000-0000-0000-0000-0000000000d1';
  if n <> 0 then raise exception 'A から B の hypothesis_growth_checks が見える'; end if;

  -- B の仮説には書けない
  begin
    insert into hypothesis_growth_checks (hypothesis_id, user_id)
    values ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000a');
    raise exception 'A が B の仮説に書き込めてしまう';
  exception when insufficient_privilege then null;
  end;

  -- B の行は更新できない（0 件）
  update hypothesis_growth_checks set graduates = 'no'
    where hypothesis_id = '00000000-0000-0000-0000-0000000000d1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B の行を更新できてしまう'; end if;

  -- 3 つの値以外は拒否
  begin
    update hypothesis_growth_checks set graduates = 'maybe'
      where hypothesis_id = '00000000-0000-0000-0000-0000000000c1';
    raise exception 'graduates の check 制約が効いていない';
  exception when check_violation then null;
  end;
  begin
    update hypothesis_growth_checks set product = 'maybe'
      where hypothesis_id = '00000000-0000-0000-0000-0000000000c1';
    raise exception 'product の check 制約が効いていない';
  exception when check_violation then null;
  end;

  -- メモは 500 文字まで
  update hypothesis_growth_checks set note = repeat('あ', 500)
    where hypothesis_id = '00000000-0000-0000-0000-0000000000c1';
  begin
    update hypothesis_growth_checks set note = repeat('あ', 501)
      where hypothesis_id = '00000000-0000-0000-0000-0000000000c1';
    raise exception 'note の 500 文字制限が効いていない';
  exception when check_violation then null;
  end;
end $$;
rollback;

-- anon は読めない
begin;
set local role anon;
do $$
begin
  begin
    perform 1 from hypothesis_growth_checks;
    raise exception 'anon が hypothesis_growth_checks を読めてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 後始末
delete from hypothesis_growth_checks
  where hypothesis_id in ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1');
delete from hypotheses where code = '99994';
delete from stocks where code = '99994';
