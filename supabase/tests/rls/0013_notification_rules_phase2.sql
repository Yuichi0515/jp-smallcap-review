-- 0017 で足した catalyst_dividend、earnings_date、hypothesis_break の種類のテスト。ユーザー A = ...0a。
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  insert into notification_rules (type, priority) values ('catalyst_dividend', 'high');
  insert into notification_rules (type, priority) values ('earnings_date', 'mid');
  insert into notification_rules (type, priority) values ('hypothesis_break', 'high');
  select count(*) into n from notification_rules
    where type in ('catalyst_dividend', 'earnings_date', 'hypothesis_break');
  if n <> 3 then
    raise exception 'フェーズ2の 3 種類の設定を保存できていない（% 件）', n;
  end if;
  -- 知らない種類は拒否される
  begin
    insert into notification_rules (type, priority) values ('foo', 'high');
    raise exception '知らない種類が check 制約で拒否されていない';
  exception when check_violation then null;
  end;
end $$;
rollback;
