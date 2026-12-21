-- 適時開示の通知 2 種類（disclosure_earnings、disclosure_large_holding）を、通知設定の type に足す。
-- 既存の 12 種類と、既存の行・データは変えない。
alter table notification_rules drop constraint if exists notification_rules_type_check;
alter table notification_rules add constraint notification_rules_type_check check (type in (
  'stop_loss', 'target', 'new_candidate', 'kiyohara_change', 'volume_surge', 'review_due',
  'catalyst_activist', 'catalyst_kiyohara_realistic', 'catalyst_tob',
  'catalyst_dividend', 'earnings_date', 'hypothesis_break',
  'disclosure_earnings', 'disclosure_large_holding'
));
