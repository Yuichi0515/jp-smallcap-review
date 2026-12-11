import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS, mergeParams, type StockRow } from "@/lib/screening/rules";
import { buildPreview, previewChange } from "./preview";

const base = {
  market: "グロース",
  close: 500,
  market_cap: 5e9,
  avg_turnover_20d: 5e7,
  price_days: 100,
  pbr: 1,
  flags: [],
};
const row = (code: string, ratio: number, extra: Partial<StockRow> = {}): StockRow => ({
  ...base,
  code,
  net_cash_ratio: ratio,
  ...extra,
});
const rows = [row("1111", 0.9), row("2222", 0.7), row("3333", 0.6), row("4444", 0.3)];

describe("buildPreview", () => {
  it("該当数は top_n で切る前の数、候補は top_n 件まで", () => {
    const params = mergeParams({ kiyohara: { top_n: 2 } });
    const p = buildPreview("kiyohara", rows, params);
    expect(p.hitCount).toBe(3);
    expect(p.candidates).toHaveLength(2);
  });

  it("条件を厳しくすると該当数が減る", () => {
    const params = mergeParams({ kiyohara: { min_net_cash_ratio: 0.8 } });
    expect(buildPreview("kiyohara", rows, params).hitCount).toBe(1);
  });
});

describe("diffCandidates / previewChange", () => {
  it("新しく入る銘柄と外れる銘柄を返す", () => {
    const active = mergeParams({ kiyohara: { min_net_cash_ratio: 0.8 } });
    const r = previewChange("kiyohara", rows, DEFAULT_PARAMS, active);
    expect(r.hitCount).toBe(3);
    expect(r.entered).toEqual(["2222", "3333"]);
    expect(r.left).toEqual([]);
    const back = previewChange("kiyohara", rows, active, DEFAULT_PARAMS);
    expect(back.entered).toEqual([]);
    expect(back.left).toEqual(["2222", "3333"]);
  });
});
