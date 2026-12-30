import { describe, expect, it } from "vitest";
import { formatReasons, formatScore, formatYen, splitReasons } from "./format";

describe("formatYen", () => {
  it.each([
    [1_234_500_000, "12.3億円"],
    [300_000_000, "3億円"],
    [95_000_000, "9500万円"],
    [12_500, "1.3万円"],
    [500, "500円"],
    [-250_000_000, "-2.5億円"],
    [null, "-"],
    [undefined, "-"],
    [Number.NaN, "-"],
  ])("%s → %s（金額は億円・万円で表示する）", (input, expected) => {
    expect(formatYen(input)).toBe(expected);
  });
});

describe("formatScore", () => {
  it("小数 1 桁で表示し、null は -", () => {
    expect(formatScore(12.34)).toBe("12.3");
    expect(formatScore(5)).toBe("5");
    expect(formatScore(null)).toBe("-");
  });
});

describe("formatReasons", () => {
  it("指標名と点数を並べ、形の違う要素は読み飛ばす", () => {
    expect(
      formatReasons([{ metric: "pbr", value: 0.8, points: 2 }, { metric: "per" }, 1, null]),
    ).toBe("pbr（2点）、per");
  });
  it("配列でなければ空文字", () => {
    expect(formatReasons(null)).toBe("");
  });
});

describe("splitReasons", () => {
  it("合流は、当てはまる将来性を理由に足し、減点を分ける", () => {
    expect(
      splitReasons([
        { kind: "metric", metric: "cash_adjusted_per", points: 27.54 },
        { kind: "penalty", metric: "overheated", points: -10 },
        { kind: "future", metric: "founder_active", result: "当てはまる", points: 25 },
        { kind: "future", metric: "uptrend", result: "不明", points: 0 },
      ]),
    ).toEqual({ plus: "現金を除いた PER 27.5点、創業社長", minus: "市場が過熱 −10点" });
  });

  it("清原流と遠藤流の指標も日本語にし、形の違う要素は読み飛ばす", () => {
    expect(splitReasons([{ metric: "pbr", points: 20 }, { metric: "xyz" }, 1, null])).toEqual({
      plus: "PBR 20点、xyz",
      minus: "",
    });
    expect(splitReasons(null)).toEqual({ plus: "", minus: "" });
  });
});
