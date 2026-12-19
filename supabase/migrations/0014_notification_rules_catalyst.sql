-- カタリスト通知の 2 種類（catalyst_activist、catalyst_kiyohara_realistic）を、通知設定の type に足す。
-- 既存の 6 種類と、既存の行・データは変えない。
alter table notification_rules drop constraint if exists notification_rules_type_check;
alter table notification_rules add constraint notification_rules_type_check check (type in (
  'stop_loss', 'target', 'new_candidate', 'kiyohara_change', 'volume_surge', 'review_due',
  'catalyst_activist', 'catalyst_kiyohara_realistic'
));
