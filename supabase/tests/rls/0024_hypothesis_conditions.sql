-- 0029 で hypotheses に足した列の、アクセス制御と check 制約のテスト。
insert into stocks (code, name) values ('99994', 'RLS テスト') on conflict do nothing;
insert into hypotheses (id, user_id, code, body) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000b', '99994', 'B の仮説');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int; bad jsonb;
begin
  insert into hypotheses (code, body, catalyst, judge_on, win_checks, lose_checks, ai_draft)
  values ('99994', 'A の仮説', '上方修正', '2027-02-26',
    '[{"metric":"price","op":">=","value":1300}]', '[{"metric":"op_growth","op":"<=","value":-0.1}]', '{}');
  -- 今までどおり、本文だけでも保存できる
  insert into hypotheses (code, body) values ('99994', '本文だけ');

  update hypotheses set catalyst = 'x' where id = '00000000-0000-0000-0000-0000000000d1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A が B の仮説を更新できてしまう'; end if;

  foreach bad in array array[
    '{}', '[1]', '[{"metric":"per","op":">=","value":1}]', '[{"metric":"price","op":">","value":1}]',
    '[{"metric":"price","op":">=","value":"1"}]', '[{"metric":"price","op":">="}]', 'null'
  ]::jsonb[] loop
    begin
      insert into hypotheses (code, body, win_checks) values ('99994', 'x', bad);
      raise exception '正しくない条件を保存できてしまう: %', bad;
    exception when check_violation then null;
    end;
  end loop;
  begin
    insert into hypotheses (code, body, catalyst) values ('99994', 'x', repeat('あ', 1001));
    raise exception 'catalyst の 1000 文字制限が効いていない';
  exception when check_violation then null;
  end;
end $$;
rollback;

delete from hypotheses where code = '99994';
delete from stocks where code = '99994';
