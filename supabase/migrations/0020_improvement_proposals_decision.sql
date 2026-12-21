-- 月次の改善提案に、対象の月と、採用か見送りの理由・日時を足す。
-- 既存の列・データ・RLS（improvement_proposals_owner）は変えない。
alter table improvement_proposals
  add column period_month text check (period_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  add column decision_note text,
  add column decided_at timestamptz;
