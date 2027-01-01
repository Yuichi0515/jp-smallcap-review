// 段階に分けた購入計画のテスト。期待値は web/tests/expected/buy_plan.json（読むだけ）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { calcSteps, PROMISING_CRITERIA, type PlannedStep, type StepInput, unmetPromising } from "./steps";

type Expected = {
  steps: Omit<PlannedStep, "when">[];
  qty: number;
  amount: number;
  avg_price: number | null;
  stop_price: number | null;
  loss_yen: number;
  loss_of_capital: number;
  reward_risk: number | null;
};
const path = fileURLToPath(new URL("../../../tests/expected/buy_plan.json", import.meta.url));
const data = JSON.parse(readFileSync(path, "utf-8")) as {
  criteria: { min_confidence: number; min_reward_risk: number };
  step_cases: {
    name: string;
    input: {
      budget: number;
      close: number;
      max_price: number;
      stop: number | null;
      target: number | null;
      steps: StepInput[];
    };
    expected: Expected;
  }[];
  promising_cases: {
    name: string;
    confidence: number | null;
    reward_risk: number | null;
    unmet: string[];
  }[];
};

function expectClose(actual: number | null, expected: number | null) {
  if (actual === null || expected === null) expect(actual).toBe(expected);
  else expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.000001);
}

describe("段階に分けた購入計画（期待値の全例）", () => {
  it.each(data.step_cases)("$name", ({ input, expected: e }) => {
    const { max_price: maxPrice, ...rest } = input;
    const r = calcSteps({ ...rest, maxPrice });
    expect(r.steps).toEqual(e.steps.map((s, i) => ({ when: input.steps[i].when, ...s })));
    expect(r.qty).toBe(e.qty);
    expectClose(r.amount, e.amount);
    expect(r.amount).toBeLessThanOrEqual(input.budget);
    expectClose(r.avgPrice, e.avg_price);
    expectClose(r.stopPrice, e.stop_price);
    expectClose(r.lossYen, e.loss_yen);
    expectClose(r.lossOfCapital, e.loss_of_capital);
    expectClose(r.rewardRisk, e.reward_risk);
  });
});

describe("有望の基準（期待値の全例）", () => {
  it("基準の値は期待値と同じ", () => {
    expect(PROMISING_CRITERIA).toEqual({
      minConfidence: data.criteria.min_confidence,
      minRewardRisk: data.criteria.min_reward_risk,
    });
  });
  it.each(data.promising_cases)("$name", (c) => {
    expect(unmetPromising(c.confidence, c.reward_risk)).toEqual(c.unmet);
  });
});
