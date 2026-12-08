-- 0003 で追加した financial_statements の列を、authenticated が読めて書けないことのテスト。

-- 準備: 市場データを 1 件入れる（postgres ロール）
insert into stocks (code, name) values ('99990', 'テスト') on conflict do nothing;
insert into financial_statements (code, disclosed_date, period_type, disc_no, sales, forecast_dividend_annual)
values ('99990', '2026-08-07', '1Q', '20260807400000', 60000000000, 120);

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare v numeric;
begin
  -- 読める
  select sales into v from financial_statements where code = '99990';
  if v is distinct from 60000000000 then raise exception 'authenticated が追加した列 sales を読めない'; end if;
  perform disc_no, doc_type, period_end, fiscal_year_end, op_income, ordinary_income,
    shareholders_equity, forecast_sales, forecast_op_income, forecast_net_profit,
    dividend_annual, forecast_dividend_annual, payout_ratio, treasury_shares
  from financial_statements;

  -- 書けない
  begin
    update financial_statements set sales = 1 where code = '99990';
    raise exception 'authenticated が追加した列を更新できてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into financial_statements (code, disclosed_date, period_type, sales)
    values ('99990', '2026-08-08', '2Q', 1);
    raise exception 'authenticated が財務情報を追加できてしまう';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from financial_statements where code = '99990';
    raise exception 'authenticated が財務情報を削除できてしまう';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

delete from financial_statements where code = '99990';
delete from stocks where code = '99990';
