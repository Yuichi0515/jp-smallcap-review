// スクリーニング関数のテスト。期待値は batch/tests/expected/m2_screening.json（読むだけ）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PARAMS,
  mergeParams,
  screen,
  type PartialScreeningParams,
  type StockRow,
} from "./rules";

type Case = {
  name: string;
  input: { params: "default" | PartialScreeningParams; stocks: StockRow[] | string };
  expected: {
    universe?: string[];
    excluded?: Record<string, string>;
    kiyohara?: [string, number][];
    endo?: [string, number][];
  };
};

const path = fileURLToPath(
  new URL("../../../../batch/tests/expected/m2_screening.json", import.meta.url),
);
const data = JSON.parse(readFileSync(path, "utf-8")) as {
  default_params: unknown;
  cases: Case[];
};
const s1Stocks = data.cases[0].input.stocks as StockRow[];
const TOL = 0.000001;

function stocksOf(c: Case): StockRow[] {
  return typeof c.input.stocks === "string" ? s1Stocks : c.input.stocks;
}

function assertPairs(
  actual: { code: string; score: number }[],
  expected: [string, number][],
) {
  expect(actual.map((a) => a.code)).toEqual(expected.map((e) => e[0]));
  actual.forEach((a, i) => {
    expect(Math.abs(a.score - expected[i][1])).toBeLessThanOrEqual(TOL);
  });
}

describe("スクリーニング（バッチと同じ結果）", () => {
  it("初期値が JSON の default_params と同じ", () => {
    expect(DEFAULT_PARAMS).toEqual(data.default_params);
  });

  it("一部だけの params は区分ごとに初期値へ上書きされる", () => {
    const p = mergeParams({ kiyohara: { top_n: 2 } });
    expect(p.kiyohara.top_n).toBe(2);
    expect(p.kiyohara.min_net_cash_ratio).toBe(0.5);
    expect(p.universe).toEqual(DEFAULT_PARAMS.universe);
    expect(p.endo).toEqual(DEFAULT_PARAMS.endo);
    expect(DEFAULT_PARAMS.kiyohara.top_n).toBe(10);
  });

  for (const c of data.cases) {
    it(`${c.name.split(" ")[0]}: ユニバース・除外理由・順位・スコアが期待値と一致する`, () => {
      const params = c.input.params === "default" ? null : c.input.params;
      const r = screen(stocksOf(c), params);
      const exp = c.expected;
      if (exp.universe) expect(r.universe).toEqual(exp.universe);
      if (exp.excluded) expect(r.excluded).toEqual(exp.excluded);
      if (exp.kiyohara) assertPairs(r.kiyohara, exp.kiyohara);
      if (exp.endo) assertPairs(r.endo, exp.endo);
    });
  }

  it("入力の銘柄の並びが違っても結果は同じ", () => {
    const a = screen(s1Stocks);
    const b = screen([...s1Stocks].reverse());
    expect(b).toEqual(a);
  });
});

describe("条件を変えると結果が変わる", () => {
  it("時価総額の上限を下げるとユニバースの該当数が減る", () => {
    const base = screen(s1Stocks);
    const lower = screen(s1Stocks, { universe: { max_market_cap: 1000000000 } });
    expect(lower.universe.length).toBeLessThan(base.universe.length);
    expect(lower.universe).toEqual([]);
    expect(lower.excluded["1001"]).toBe("market_cap");
  });

  it("清原流の比率の下限を上げると候補が減る", () => {
    const base = screen(s1Stocks);
    const strict = screen(s1Stocks, { kiyohara: { min_net_cash_ratio: 1.0 } });
    expect(strict.kiyohara.map((c) => c.code)).toEqual(["1001"]);
    expect(strict.kiyohara.length).toBeLessThan(base.kiyohara.length);
  });

  it("入力の params を書き換えない", () => {
    const params: PartialScreeningParams = { kiyohara: { top_n: 1 } };
    screen(s1Stocks, params);
    expect(params).toEqual({ kiyohara: { top_n: 1 } });
    expect(DEFAULT_PARAMS.kiyohara.top_n).toBe(10);
  });
});
