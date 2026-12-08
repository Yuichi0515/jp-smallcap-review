-- 0004 で追加した metrics_daily の列を、authenticated が読めて書けないことのテスト。

-- 準備: 市場データを 1 件入れる（postgres ロール）
insert into stocks (code, name) values ('99991', 'テスト') on conflict do nothing;
insert into metrics_daily (code, metric_date, op_growth, kiyohara_level, temperature)
values ('99991', '2026-08-07', 0.25, 'A', '中立');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare v numeric;
begin
  -- 読める
  select op_growth into v from metrics_daily where code = '99991';
  if v is distinct from 0.25 then raise exception 'authenticated が追加した列 op_growth を読めない'; end if;
  perform op_growth, avg_turnover_20d, dividend_yield, payout_ratio, ma_gap_25d,
    volume_ratio, position_52w, kiyohara_level, temperature
  from metrics_daily;

  -- 書けない
  begin
    update metrics_daily set op_growth = 1 where code = '99991';
    raise exception 'authenticated が追加した列を更新できてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into metrics_daily (code, metric_date, temperature)
    values ('99991', '2026-08-08', '過熱');
    raise exception 'authenticated が指標を追加できてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from metrics_daily where code = '99991';
    raise exception 'authenticated が指標を削除できてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

delete from metrics_daily where code = '99991';
delete from stocks where code = '99991';
