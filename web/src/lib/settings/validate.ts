import type { Priority } from "@/lib/notifications/store";
import { ALL_RULE_TYPES, type RuleSetting, type RuleType } from "./defaults";

export type RawSettings = Record<string, string | undefined>;

export type SettingsResult =
  | { ok: true; rules: Record<RuleType, RuleSetting> }
  | { ok: false; errors: Record<string, string> };

export const STOP_PCT_ERROR = "0 より大きく 50 以下の数を入れてください";
export const RATIO_ERROR = "1 以上の数を入れてください";
export const WEEKDAY_ERROR = "曜日を選んでください";
/** 振り返りを頼む曜日。番号はバッチと同じ（月曜が 0） */
export const REVIEW_WEEKDAYS = ["月", "火", "水", "木", "金"] as const;
const PRIORITIES: readonly string[] = ["high", "mid", "low"];

function toNumber(raw: string | undefined): number | null {
  const text = (raw ?? "").trim();
  if (text === "") return null;
  const v = Number(text);
  return Number.isFinite(v) ? v : null;
}

/** 損切り接近のしきい値（%）を検証し、小数にする（3 → 0.03）。0 より大きく 50 以下。 */
export function parseStopPct(raw: string | undefined): { value: number } | { error: string } {
  const v = toNumber(raw);
  if (v === null || v <= 0 || v > 50) return { error: STOP_PCT_ERROR };
  return { value: Number((v / 100).toFixed(6)) };
}

/** 保存されている小数のしきい値を画面用の % にする（0.03 → 3）。 */
export function toPercent(fraction: number): number {
  return Number((fraction * 100).toFixed(4));
}

/** 出来高急増の倍率を検証する。1 以上。 */
export function parseRatio(raw: string | undefined): { value: number } | { error: string } {
  const v = toNumber(raw);
  if (v === null || v < 1) return { error: RATIO_ERROR };
  return { value: v };
}

/**
 * 設定画面の入力を検証する。キーは `<type>.enabled`、`<type>.priority`、
 * `stop_loss.near_stop_pct`（%）、`volume_surge.ratio`、
 * `review_due.weekly_weekday`（0〜4）、`review_due.monthly`、`review_due.proposal`（改善提案）。`current` の params の上に値を重ねる。
 */
export function validateSettings(
  form: RawSettings,
  current: Record<RuleType, RuleSetting>,
): SettingsResult {
  const errors: Record<string, string> = {};
  const rules = {} as Record<RuleType, RuleSetting>;
  for (const type of ALL_RULE_TYPES) {
    const priority = form[type + ".priority"] ?? "";
    if (!PRIORITIES.includes(priority)) errors[type + ".priority"] = "優先度を選んでください";
    rules[type] = {
      enabled: form[type + ".enabled"] === "on",
      priority: priority as Priority,
      params: { ...current[type].params },
    };
  }
  const stop = parseStopPct(form["stop_loss.near_stop_pct"]);
  if ("error" in stop) errors["stop_loss.near_stop_pct"] = stop.error;
  else rules.stop_loss.params.near_stop_pct = stop.value;
  const ratio = parseRatio(form["volume_surge.ratio"]);
  if ("error" in ratio) errors["volume_surge.ratio"] = ratio.error;
  else rules.volume_surge.params.ratio = ratio.value;
  const weekday = toNumber(form["review_due.weekly_weekday"]);
  if (weekday === null || !REVIEW_WEEKDAYS[weekday]) errors["review_due.weekly_weekday"] = WEEKDAY_ERROR;
  else rules.review_due.params.weekly_weekday = weekday;
  rules.review_due.params.monthly = form["review_due.monthly"] === "on";
  rules.review_due.params.proposal = form["review_due.proposal"] === "on";
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, rules };
}
