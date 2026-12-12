import { describe, expect, it } from "vitest";
import { defaultPeriod, validateAiResult, validateReviewInput } from "./validate";

describe("defaultPeriod", () => {
  it("水曜なら、その週の月曜から日曜", () => {
    expect(defaultPeriod("2026-12-09")).toEqual({ start: "2026-12-07", end: "2026-12-13" });
  });
  it("日曜ならその週（直前の月曜から）", () => {
    expect(defaultPeriod("2026-12-13")).toEqual({ start: "2026-12-07", end: "2026-12-13" });
  });
  it("月曜はその日から", () => {
    expect(defaultPeriod("2026-12-07")).toEqual({ start: "2026-12-07", end: "2026-12-13" });
  });
});

describe("validateReviewInput", () => {
  const ok = { periodStart: "2026-12-07", periodEnd: "2026-12-13", body: " 今週は様子見 " };
  it("正しい入力は空白を取り除いて通す", () => {
    expect(validateReviewInput(ok)).toEqual({
      ok: true,
      value: { periodStart: "2026-12-07", periodEnd: "2026-12-13", body: "今週は様子見" },
    });
  });
  it("期間の開始が終了より後のときはエラー", () => {
    const r = validateReviewInput({ ...ok, periodStart: "2026-12-14" });
    expect(r).toEqual({ ok: false, error: "開始日は終了日以前にしてください" });
  });
  it("開始と終了が同じ日は通す", () => {
    expect(validateReviewInput({ ...ok, periodEnd: "2026-12-07" }).ok).toBe(true);
  });
  it("存在しない日付や空はエラー", () => {
    expect(validateReviewInput({ ...ok, periodStart: "2026-02-30" }).ok).toBe(false);
    expect(validateReviewInput({ ...ok, periodEnd: "" }).ok).toBe(false);
  });
  it("本文が空、長すぎるときはエラー", () => {
    expect(validateReviewInput({ ...ok, body: "  " }).ok).toBe(false);
    expect(validateReviewInput({ ...ok, body: "あ".repeat(5001) }).ok).toBe(false);
  });
});

describe("validateAiResult", () => {
  it("空はエラー、通常は trim して通す", () => {
    expect(validateAiResult(" ").ok).toBe(false);
    expect(validateAiResult(" 分析 ")).toEqual({ ok: true, value: "分析" });
    expect(validateAiResult("あ".repeat(20001)).ok).toBe(false);
  });
});
