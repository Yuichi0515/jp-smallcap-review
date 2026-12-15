-- M5: 日足を日付で絞る問い合わせ（スクリーニング、通知の判定など）が、全件を走査して
-- statement timeout になるのを防ぐ。主キーは (code, trade_date) で、日付だけの条件には使えない。
-- 既存の列とデータは変えない。何度実行しても安全。

create index if not exists daily_prices_trade_date_code_idx
  on daily_prices (trade_date, code);
