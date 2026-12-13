import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, RULE_TYPES } from "./defaults";
import {
  parseRatio,
  parseStopPct,
  RATIO_ERROR,
  STOP_PCT_ERROR,
  toPercent,
  validateSettings,
} from "./validate";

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

describe("toPercent", () => {
  it("小数を % に直す", () => {
    expect(toPercent(0.03)).toBe(3);
    expect(toPercent(0.07)).toBe(7);
  });
});

function form(): Record<string, string> {
  const f: Record<string, string> = { "stop_loss.near_stop_pct": "3", "volume_surge.ratio": "3" };
  for (const t of RULE_TYPES) {
    f[t + ".enabled"] = "on";
    f[t + ".priority"] = DEFAULT_RULES[t].priority;
  }
  return f;
}

describe("validateSettings", () => {
  it("正しい入力は 6 種類すべてを返し、他の params（days など）を保つ", () => {
    const f = form();
    delete f["target.enabled"];
    f["stop_loss.near_stop_pct"] = "5";
    const r = validateSettings(f, DEFAULT_RULES);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.rules)).toHaveLength(6);
    expect(r.rules.target.enabled).toBe(false);
    expect(r.rules.stop_loss.params).toEqual({ near_stop_pct: 0.05 });
    expect(r.rules.volume_surge.params).toEqual({ ratio: 3, days: 20 });
  });
  it("しきい値と倍率が範囲外なら、項目ごとのエラーを返す", () => {
    const f = form();
    f["stop_loss.near_stop_pct"] = "0";
    f["volume_surge.ratio"] = "0.9";
    expect(validateSettings(f, DEFAULT_RULES)).toEqual({
      ok: false,
      errors: { "stop_loss.near_stop_pct": STOP_PCT_ERROR, "volume_surge.ratio": RATIO_ERROR },
    });
  });
  it("優先度が不正ならエラー", () => {
    const f = form();
    f["target.priority"] = "x";
    expect(validateSettings(f, DEFAULT_RULES).ok).toBe(false);
  });
});
