import type { Priority } from "@/lib/notifications/store";

export const RULE_TYPES = [
  "stop_loss",
  "target",
  "new_candidate",
  "kiyohara_change",
  "volume_surge",
  "review_due",
] as const;
/** カタリスト通知の種類。`m4_notifications.json` の対象外なので、RULE_TYPES とは分ける。 */
export const CATALYST_RULE_TYPES = [
  "catalyst_activist",
  "catalyst_kiyohara_realistic",
  "catalyst_tob",
  "catalyst_dividend",
] as const;
/** フェーズ2の通知の種類（決算発表予定、仮説の破棄条件）。これも `m4_notifications.json` の対象外。 */
export const PHASE2_RULE_TYPES = ["earnings_date", "hypothesis_break"] as const;
/** 適時開示の通知の種類（決算数値の更新、アクティビスト以外の大量保有報告）。これも `m4_notifications.json` の対象外。 */
export const DISCLOSURE_RULE_TYPES = ["disclosure_earnings", "disclosure_large_holding"] as const;
/** 決算後の仮説の自動検証の通知の種類。これも `m4_notifications.json` の対象外。 */
export const HYPOTHESIS_CHECK_RULE_TYPES = ["hypothesis_check"] as const;
/** 過去検証の完了の通知の種類。これも `m4_notifications.json` の対象外。 */
export const BACKTEST_RULE_TYPES = ["backtest_done"] as const;
/** 設定画面に出す全種類（RULE_TYPES の 6 種類、カタリストの 4 種類、フェーズ2の 2 種類、適時開示の 2 種類、仮説の検証の 1 種類、過去検証の 1 種類）。 */
export const ALL_RULE_TYPES = [
  ...RULE_TYPES,
  ...CATALYST_RULE_TYPES,
  ...PHASE2_RULE_TYPES,
  ...DISCLOSURE_RULE_TYPES,
  ...HYPOTHESIS_CHECK_RULE_TYPES,
  ...BACKTEST_RULE_TYPES,
] as const;
export type RuleType = (typeof ALL_RULE_TYPES)[number];

export const RULE_LABELS: Record<RuleType, string> = {
  stop_loss: "損切り接近・割れ",
  target: "目標価格到達",
  new_candidate: "新規候補",
  kiyohara_change: "清原流の判定変化",
  volume_surge: "出来高急増",
  review_due: "振り返り期日",
  catalyst_activist: "アクティビストの大量保有",
  catalyst_kiyohara_realistic: "清原流（現実的）の判定変化",
  catalyst_tob: "TOB・MBO",
  catalyst_dividend: "増配",
  earnings_date: "決算発表予定",
  hypothesis_break: "仮説の破棄条件",
  disclosure_earnings: "決算数値の更新",
  disclosure_large_holding: "大量保有報告（アクティビスト以外）",
  hypothesis_check: "決算後の仮説の検証",
  backtest_done: "過去検証の完了",
};

export type RuleSetting = {
  enabled: boolean;
  priority: Priority;
  /** 種類ごとの追加の設定（損切り接近のしきい値は小数、出来高の倍率など）。 */
  params: Record<string, unknown>;
};

/**
 * 通知の初期値。`batch/tests/expected/m4_notifications.json` の `default_rules` と同じ値
 * （Vitest で一致を確かめる）。params は enabled と priority 以外の項目。
 */
export const DEFAULT_RULES: Record<RuleType, RuleSetting> = {
  stop_loss: { enabled: true, priority: "high", params: { near_stop_pct: 0.03 } },
  target: { enabled: true, priority: "high", params: {} },
  new_candidate: { enabled: true, priority: "mid", params: {} },
  kiyohara_change: { enabled: true, priority: "mid", params: {} },
  volume_surge: { enabled: true, priority: "mid", params: { ratio: 3.0, days: 20 } },
  review_due: { enabled: true, priority: "low", params: { weekly_weekday: 4, monthly: true } },
  catalyst_activist: { enabled: true, priority: "high", params: {} },
  catalyst_kiyohara_realistic: { enabled: true, priority: "mid", params: {} },
  catalyst_tob: { enabled: true, priority: "high", params: {} },
  catalyst_dividend: { enabled: true, priority: "high", params: {} },
  earnings_date: { enabled: true, priority: "mid", params: {} },
  hypothesis_break: { enabled: true, priority: "high", params: {} },
  disclosure_earnings: { enabled: true, priority: "mid", params: {} },
  disclosure_large_holding: { enabled: true, priority: "mid", params: {} },
  hypothesis_check: { enabled: true, priority: "mid", params: {} },
  backtest_done: { enabled: true, priority: "low", params: {} },
};
