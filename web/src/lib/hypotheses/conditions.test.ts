import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { formatCheck, loadReportDraft, parseHypothesisDraft, validateConditions } from "./conditions";

const hypothesis = {
  reason: " 現金が多く、増益 ",
  catalyst: "上方修正",
  judge_on: "2027-02-26",
  win_condition: "増益が続く",
  lose_condition: "減益",
  biggest_worry: "1 社への依存",
  win_checks: [
    { metric: "price", op: ">=", value: "1300" },
    { metric: "per", op: ">=", value: 1 },
  ],
  lose_checks: [{ metric: "op_growth", op: "<=", value: -0.07 }],
};
const answer = (over: object = {}) =>
  `本文\n\`\`\`json\n${JSON.stringify({ format: "jpsc-analysis-v1", verdict: "buy_now", hypothesis, ...over })}\n\`\`\``;

describe("parseHypothesisDraft", () => {
  it("回答の JSON から 6 項目を読み、知らない条件は捨てる", () => {
    expect(parseHypothesisDraft(answer())).toEqual({
      ...hypothesis,
      reason: "現金が多く、増益",
      win_checks: [{ metric: "price", op: ">=", value: 1300 }],
    });
  });
  it("監視、仮説なし、理由なし、JSON なしは null", () => {
    expect(parseHypothesisDraft(answer({ verdict: "watch" }))).toBeNull();
    expect(parseHypothesisDraft(answer({ hypothesis: null }))).toBeNull();
    expect(parseHypothesisDraft(answer({ hypothesis: { ...hypothesis, reason: "" } }))).toBeNull();
    expect(parseHypothesisDraft("今すぐ買う")).toBeNull();
  });
  it("実在しない日付は空にする", () => {
    const d = parseHypothesisDraft(answer({ hypothesis: { ...hypothesis, judge_on: "2027-02-30" } }));
    expect(d?.judge_on).toBeNull();
  });
});

describe("validateConditions", () => {
  const run = (f: Record<string, string>) => validateConditions((n) => f[n] ?? null, "2027-01-01");
  it("伸びの % を割合に直し、値が空の行は使わない", () => {
    const r = run({
      catalyst: " 増配 ",
      judge_on: "2027-02-26",
      win_metric_0: "op_growth", win_op_0: ">=", win_value_0: "7",
      win_metric_1: "price", win_op_1: ">=", win_value_1: "",
    });
    expect(r.ok && r.value).toMatchObject({
      catalyst: "増配",
      judge_on: "2027-02-26",
      win_checks: [{ metric: "op_growth", op: ">=", value: 0.07 }],
      lose_checks: [],
    });
  });
  it("すべて空でもよい", () => expect(run({}).ok).toBe(true));
  it("今日以前や実在しない日、正しくない値、長すぎる文は拒否する", () => {
    expect(run({ judge_on: "2027-01-01" }).ok).toBe(false);
    expect(run({ judge_on: "2027-02-30" }).ok).toBe(false);
    expect(run({ lose_metric_0: "price", lose_op_0: "<=", lose_value_0: "abc" }).ok).toBe(false);
    expect(run({ lose_metric_0: "price", lose_op_0: "<=", lose_value_0: "-5" }).ok).toBe(false);
    expect(run({ catalyst: "あ".repeat(1001) }).ok).toBe(false);
  });
});

it("formatCheck は単位をつけて表示する", () => {
  expect(formatCheck({ metric: "price", op: ">=", value: 1300 })).toBe("株価が 1,300 円以上");
  expect(formatCheck({ metric: "op_growth", op: "<=", value: -0.07 })).toBe("営業増益率が -7% 以下");
});

describe("loadReportDraft", () => {
  const ID = "11111111-2222-3333-4444-555555555555";
  const fake = (data: unknown[]) => {
    const q: Record<string, unknown> = {
      then: (res: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(res),
    };
    for (const op of ["from", "select", "eq", "limit"]) q[op] = () => q;
    return q as unknown as SupabaseClient;
  };
  it("レポートの案とひも付いた仮説を返す", async () => {
    const r = await loadReportDraft(fake([{ id: ID, body: answer(), hypothesis_id: null }]), ID, "11110");
    expect(r).toMatchObject({ reportId: ID, hypothesisId: null, draft: { catalyst: "上方修正" } });
  });
  it("id が正しくない、またはレポートが無ければ null", async () => {
    expect(await loadReportDraft(fake([]), "x", "11110")).toBeNull();
    expect(await loadReportDraft(fake([]), ID, "11110")).toBeNull();
  });
});
