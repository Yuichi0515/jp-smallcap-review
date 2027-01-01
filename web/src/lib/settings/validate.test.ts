import { describe, expect, it } from "vitest";
import { ALL_RULE_TYPES, DEFAULT_RULES } from "./defaults";
import {
  parseRatio,
  parseStopPct,
  RATIO_ERROR,
  STOP_PCT_ERROR,
  toPercent,
  validateSettings,
  WEEKDAY_ERROR,
} from "./validate";

describe("toPercent", () => {
  it("保存された小数を画面の % にする（0.03 は 3）", () => {
    expect(toPercent(0.03)).toBe(3);
    expect(toPercent(0.075)).toBe(7.5);
  });
});

describe("parseStopPct（損切り接近のしきい値）", () => {
  it("0 は保存せずエラー、0 より大きく 50 以下は通る（0、50、50.1 の境界）", () => {
    expect(parseStopPct("0")).toEqual({ error: STOP_PCT_ERROR });
    expect(parseStopPct("0.1")).toEqual({ value: 0.001 });
    expect(parseStopPct("50")).toEqual({ value: 0.5 });
    expect(parseStopPct("50.1")).toEqual({ error: STOP_PCT_ERROR });
    expect(parseStopPct("-1")).toEqual({ error: STOP_PCT_ERROR });
    expect(parseStopPct("")).toEqual({ error: STOP_PCT_ERROR });
    expect(parseStopPct("abc")).toEqual({ error: STOP_PCT_ERROR });
  });
  it("画面の 3 は 0.03 の小数にして保存する", () => {
    expect(parseStopPct("3")).toEqual({ value: 0.03 });
    expect(parseStopPct("7")).toEqual({ value: 0.07 });
  });
});

describe("parseRatio（出来高の倍率）", () => {
  it("1 未満は保存せずエラー、1 以上は通る（0.9、1 の境界）", () => {
    expect(parseRatio("0.9")).toEqual({ error: RATIO_ERROR });
    expect(parseRatio("1")).toEqual({ value: 1 });
    expect(parseRatio("3.5")).toEqual({ value: 3.5 });
    expect(parseRatio("")).toEqual({ error: RATIO_ERROR });
  });
});

function form(): Record<string, string> {
  const f: Record<string, string> = {
    "stop_loss.near_stop_pct": "3",
    "volume_surge.ratio": "3",
    "review_due.weekly_weekday": "4",
  };
  for (const t of ALL_RULE_TYPES) {
    f[t + ".enabled"] = "on";
    f[t + ".priority"] = DEFAULT_RULES[t].priority;
  }
  return f;
}

describe("validateSettings", () => {
  it("しきい値と倍率が範囲外なら、項目ごとのエラーを返す", () => {
    const f = form();
    f["stop_loss.near_stop_pct"] = "0";
    f["volume_surge.ratio"] = "0.9";
    expect(validateSettings(f, DEFAULT_RULES)).toEqual({
      ok: false,
      errors: { "stop_loss.near_stop_pct": STOP_PCT_ERROR, "volume_surge.ratio": RATIO_ERROR },
    });
  });
  it("振り返りの曜日（月〜金）と月末と改善提案の有無を保存し、範囲外の曜日はエラー", () => {
    const r = validateSettings({ ...form(), "review_due.weekly_weekday": "0", "review_due.proposal": "on" }, DEFAULT_RULES);
    expect(r.ok && r.rules.review_due.params).toEqual({ weekly_weekday: 0, monthly: false, proposal: true });
    for (const v of ["5", "-1", "1.5", ""]) {
      const bad = validateSettings({ ...form(), "review_due.weekly_weekday": v }, DEFAULT_RULES);
      expect(bad).toEqual({ ok: false, errors: { "review_due.weekly_weekday": WEEKDAY_ERROR } });
    }
  });
  it("優先度が不正ならエラー", () => {
    const f = form();
    f["target.priority"] = "x";
    expect(validateSettings(f, DEFAULT_RULES).ok).toBe(false);
  });
});
