// 売買計画と保有の距離の計算のテスト。期待値は web/tests/expected/m3_plan.json（読むだけ）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  PLAN_DEFAULTS,
  calcDistance,
  calcPlan,
  calcProfit,
  type Distance,
  type Holding,
  type Plan,
} from "./calc";

type PlanCase = {
  name: string;
  input: { entry: number; holdings: Holding[]; avg_vol: number | null; target: number | null };
  expected: {
    per_position_budget: number;
    used: number;
    remaining: number;
    can_add: boolean;
    budget: number;
    qty: number;
    stop_price: number;
    amount: number;
    risk_yen: number;
    max_loss_per_position: number;
    odd_lot: boolean;
    volume_ratio: number | null;
    target_return: number | null;
  };
};

type DistanceCase = {
  name: string;
  input: { close: number; stop: number; target: number | null };
  expected: {
    stop_distance: number;
    target_distance: number | null;
    near_stop: boolean;
    stop_broken: boolean;
    target_reached: boolean;
  };
};

const path = fileURLToPath(new URL("../../../tests/expected/m3_plan.json", import.meta.url));
const data = JSON.parse(readFileSync(path, "utf-8")) as {
  defaults: {
    capital: number;
    max_positions: number;
    stop_loss_pct: number;
    near_stop_pct: number;
  };
  plan_cases: PlanCase[];
  distance_cases: DistanceCase[];
};

const TOLERANCE = 0.000001;

function expectClose(actual: number | null, expected: number | null) {
  if (expected === null) {
    expect(actual).toBeNull();
    return;
  }
  expect(actual).not.toBeNull();
  expect(Math.abs((actual as number) - expected)).toBeLessThanOrEqual(TOLERANCE);
}

describe("既定値", () => {
  it("既定値（資金・同時保有・損切り・損切り接近）は期待値の defaults と同じ", () => {
    expect(PLAN_DEFAULTS).toEqual({
      capital: data.defaults.capital,
      maxPositions: data.defaults.max_positions,
      stopLossPct: data.defaults.stop_loss_pct,
      nearStopPct: data.defaults.near_stop_pct,
    });
  });
});

describe("売買計画の計算（期待値の全例）", () => {
  it("期待値に plan_cases がある", () => {
    expect(data.plan_cases.length).toBeGreaterThan(0);
  });

  for (const c of data.plan_cases) {
    it(c.name, () => {
      const r: Plan = calcPlan({
        entry: c.input.entry,
        holdings: c.input.holdings,
        avgVol: c.input.avg_vol,
        target: c.input.target,
      });
      const e = c.expected;
      expectClose(r.perPositionBudget, e.per_position_budget);
      expectClose(r.used, e.used);
      expectClose(r.remaining, e.remaining);
      expect(r.canAdd).toBe(e.can_add);
      expectClose(r.budget, e.budget);
      expect(r.qty).toBe(e.qty);
      expectClose(r.stopPrice, e.stop_price);
      expectClose(r.amount, e.amount);
      expectClose(r.riskYen, e.risk_yen);
      expectClose(r.maxLossPerPosition, e.max_loss_per_position);
      expect(r.oddLot).toBe(e.odd_lot);
      expectClose(r.volumeRatio, e.volume_ratio);
      expectClose(r.targetReturn, e.target_return);
    });
  }
});

describe("損切り・目標までの距離の計算（期待値の全例）", () => {
  it("期待値に distance_cases がある", () => {
    expect(data.distance_cases.length).toBeGreaterThan(0);
  });

  for (const c of data.distance_cases) {
    it(c.name, () => {
      const r: Distance = calcDistance(c.input);
      const e = c.expected;
      expectClose(r.stopDistance, e.stop_distance);
      expectClose(r.targetDistance, e.target_distance);
      expect(r.nearStop).toBe(e.near_stop);
      expect(r.stopBroken).toBe(e.stop_broken);
      expect(r.targetReached).toBe(e.target_reached);
    });
  }
});

type ProfitCase = {
  name: string;
  input: { entry: number | null; amount: number; close: number | null };
  expected: { qty: number | null; profit_yen: number | null; profit_rate: number | null };
};

describe("calcProfit（期待値 profit_cases）", () => {
  const { profit_cases } = JSON.parse(readFileSync(path, "utf-8")) as {
    profit_cases: ProfitCase[];
  };
  it.each(profit_cases)("$name", ({ input, expected }) => {
    const p = calcProfit(input);
    expectClose(p.qty, expected.qty);
    expectClose(p.profitYen, expected.profit_yen);
    expectClose(p.profitRate, expected.profit_rate);
  });
});
