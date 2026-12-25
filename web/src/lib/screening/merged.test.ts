// 合流戦略の選定のテスト。期待値は batch/tests/expected/m7_merged.json（読むだけ）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MERGED_PARAMS,
  mergeMergedParams,
  screenMerged,
  type MergedStockRow,
  type PartialMergedParams,
} from "./merged";

type Case = {
  name: string;
  params: PartialMergedParams;
  expected: {
    universe: string[];
    cash_adjusted_per: Record<string, number | null>;
    future_score: Record<string, number>;
    unmet: Record<string, string[]>;
    merged: [string, number][];
  };
};

const path = fileURLToPath(
  new URL("../../../../batch/tests/expected/m7_merged.json", import.meta.url),
);
const data = JSON.parse(readFileSync(path, "utf-8")) as {
  default_params: unknown;
  stocks: MergedStockRow[];
  cases: Case[];
};
const TOL = 0.000001;

function assertMap(
  actual: Record<string, number | null>,
  expected: Record<string, number | null>,
) {
  expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
  for (const [code, e] of Object.entries(expected)) {
    if (e === null) expect(actual[code]).toBeNull();
    else expect(Math.abs((actual[code] as number) - e)).toBeLessThanOrEqual(TOL);
  }
}

describe("合流戦略（バッチと同じ結果）", () => {
  it("初期値が JSON の default_params と同じ", () => {
    expect(DEFAULT_MERGED_PARAMS).toEqual(data.default_params);
    expect(mergeMergedParams()).toEqual(data.default_params);
  });

  for (const c of data.cases) {
    it(c.name, () => {
      const r = screenMerged(data.stocks, c.params);
      expect(r.universe).toEqual(c.expected.universe);
      assertMap(r.cash_adjusted_per, c.expected.cash_adjusted_per);
      assertMap(r.future_score, c.expected.future_score);
      expect(r.unmet).toEqual(c.expected.unmet);
      expect(r.merged.map((m) => m.code)).toEqual(
        c.expected.merged.map((e) => e[0]),
      );
      r.merged.forEach((m, i) => {
        expect(Math.abs(m.score - c.expected.merged[i][1])).toBeLessThanOrEqual(
          TOL,
        );
      });
    });
  }

  it("mode が required、penalty、off のどれでもないとき、エラーになる", () => {
    const bad = {
      merged: { conditions: { per: { mode: "strict" } } },
    } as unknown as PartialMergedParams;
    expect(() => mergeMergedParams(bad)).toThrow();
    expect(() => screenMerged(data.stocks, bad)).toThrow();
  });
});
