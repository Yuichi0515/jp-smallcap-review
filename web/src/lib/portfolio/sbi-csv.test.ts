import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mergeHoldings, parseSbiHoldings, parseSbiHoldingsText } from "./sbi-csv";

function sample(): ArrayBuffer {
  const b = readFileSync("tests/fixtures/sbi_portfolio_sample.csv");
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

describe("sbi-csv", () => {
  it("株式の保有（銘柄コード、銘柄名、保有株数、取得単価、預り区分）を返す。銘柄名は NFKC", () => {
    const h = parseSbiHoldings(sample());
    expect(h).toHaveLength(4);
    expect(h[0]).toEqual({
      code: "7371",
      name: "Zenken",
      shares: 100,
      acquisitionPrice: 700,
      account: "株式（特定預り）",
    });
    expect(h[2].account).toContain("NISA");
  });

  it("投資信託と合計の表は無視する", () => {
    const h = parseSbiHoldings(sample());
    expect(h.map((x) => x.code)).toEqual(["7371", "4755", "7371", "2914"]);
  });

  it("預り区分をまたぐ同じ銘柄を合算し、取得単価は加重平均（小数 2 桁）", () => {
    const m = mergeHoldings(parseSbiHoldings(sample()));
    const by = Object.fromEntries(m.map((x) => [x.code, x]));
    expect(by["7371"].shares).toBe(150);
    expect(by["7371"].acquisitionPrice).toBe(743.33);
    expect(by["4755"].shares).toBe(300);
    expect(by["2914"].shares).toBe(1);
    expect(m).toHaveLength(3);
  });

  it("列が欠けた CSV は、足りない列を示して止まる", () => {
    const csv = "株式（特定預り）\n\n銘柄コード,銘柄名称,保有株数\n";
    expect(() => parseSbiHoldingsText(csv)).toThrow(/取得単価/);
  });

  it("空のファイルはエラー", () => {
    expect(() => parseSbiHoldingsText("")).toThrow("空");
    expect(() => parseSbiHoldings(new ArrayBuffer(0))).toThrow("空");
  });

  it("株式が 0 件の CSV はエラー", () => {
    const csv = "株式（特定預り）\n\n銘柄コード,銘柄名称,保有株数,取得単価\n\n";
    expect(() => parseSbiHoldingsText(csv)).toThrow("見つかりません");
  });
});
