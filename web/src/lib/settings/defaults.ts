import type { Priority } from "@/lib/notifications/store";

export const RULE_TYPES = [
  "stop_loss",
  "target",
  "new_candidate",
  "kiyohara_change",
  "volume_surge",
  "review_due",
] as const;
export type RuleType = (typeof RULE_TYPES)[number];

export const RULE_LABELS: Record<RuleType, string> = {
  stop_loss: "損切り接近・割れ",
  target: "目標価格到達",
  new_candidate: "新規候補",
  kiyohara_change: "清原流の判定変化",
  volume_surge: "出来高急増",
  review_due: "振り返り期日",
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
};
