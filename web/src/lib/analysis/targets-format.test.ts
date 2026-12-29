import { describe, expect, it } from "vitest";
import { analysisHref, formatExcludeReasons, formatPick } from "./targets-format";

describe("今日の分析対象の表示", () => {
  it("選ばれた戦略と順位とスコアを「合流 1 位 88.2 点」の形にする", () => {
    expect(formatPick({ strategy: "merged", rank: 1, score: 88.2 })).toBe("合流 1 位 88.2 点");
    expect(formatPick({ strategy: "kiyohara", rank: 3, score: 70 })).toBe("清原流 3 位 70 点");
  });

  it("外した理由を日本語にして「、」でつなぐ", () => {
    expect(formatExcludeReasons(["holding", "tob"])).toBe("保有中、公開買付の書類あり");
    expect(formatExcludeReasons(["analyzed"])).toBe("最近分析済み");
  });

  it("銘柄ページの #analysis へのリンクを作る", () => {
    expect(analysisHref("13010")).toBe("/stocks/13010#analysis");
  });
});
