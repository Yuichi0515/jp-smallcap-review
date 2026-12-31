import { describe, expect, it } from "vitest";
import { analysisHref, formatExcludeReasons, formatPick, formatStreak, formatUnmet } from "./targets-format";

describe("今日の分析対象の表示", () => {
  it("選ばれた戦略と順位とスコアを「合流 1 位 88.2 点」の形にする", () => {
    expect(formatPick({ strategy: "merged", rank: 1, score: 88.2 })).toBe("合流 1 位 88.2 点");
    expect(formatPick({ strategy: "kiyohara", rank: 3, score: 70 })).toBe("清原流 3 位 70 点");
  });

  it("外した理由を日本語にして「、」でつなぐ", () => {
    expect(formatExcludeReasons(["holding", "tob"])).toBe("保有中、公開買付の書類あり");
    expect(formatExcludeReasons(["analyzed"])).toBe("最近分析済み");
  });

  it("連続日数を「3 営業日連続」にし、10 日以上は「10 営業日以上連続」にする", () => {
    expect(formatStreak(3)).toBe("3 営業日連続");
    expect(formatStreak(9)).toBe("9 営業日連続");
    expect(formatStreak(10)).toBe("10 営業日以上連続");
  });

  it("満たしていないしきい値を日本語で出す", () => {
    expect(formatUnmet(["streak", "heat", "profit"], 2)).toBe(
      "連続 2 日（3 日から）、熱量がまだ低い、利益の裏付けが足りない",
    );
  });

  it("銘柄ページの #analysis へのリンクを作る", () => {
    expect(analysisHref("13010")).toBe("/stocks/13010#analysis");
  });
});
