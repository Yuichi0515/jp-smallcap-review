import { describe, expect, it } from "vitest";
import type { HoldingRow } from "@/lib/home/load";
import { buildSummary, inPeriod, PROMPT_HEADER } from "./summary";

const hyp = (createdDate: string) => ({
  code: "1111",
  name: "A社",
  status: "open" as const,
  excerpt: "割安",
  createdDate,
});

describe("inPeriod", () => {
  it("期間の両端を含み、外は除く", () => {
    const rows = [hyp("2026-12-06"), hyp("2026-12-07"), hyp("2026-12-13"), hyp("2026-12-14")];
    expect(inPeriod(rows, "2026-12-07", "2026-12-13").map((r) => r.createdDate)).toEqual([
      "2026-12-07",
      "2026-12-13",
    ]);
  });
});

describe("buildSummary", () => {
  const holding: HoldingRow = {
    code: "1111",
    name: "A社",
    amount: 100000,
    entry: 1000,
    profit: { qty: 100, profitYen: 0, profitRate: 0 },
    close: 1000,
    stop: 950,
    target: 1200,
    distance: {
      stopDistance: 0.05,
      targetDistance: 0.2,
      nearStop: false,
      stopBroken: false,
      targetReached: false,
    },
    history: [],
    hypothesis: null,
  };

  it("指示文に前置きを出さない旨を含む", () => {
    expect(PROMPT_HEADER).toContain("以前の会話によると");
    expect(PROMPT_HEADER).toContain("前置きは書かず");
  });

  it("期間・本文・仮説の状態・保有の距離をまとめる", () => {
    const text = buildSummary({
      periodStart: "2026-12-07",
      periodEnd: "2026-12-13",
      body: "様子見",
      hypotheses: [hyp("2026-12-08")],
      holdings: [holding],
    });
    expect(text).toContain("2026-12-07 〜 2026-12-13");
    expect(text).toContain("様子見");
    expect(text).toContain("- A社（検証中）: 割安");
    expect(text).toContain("- A社: 損切りまで 5.0%、目標まで 20.0%");
  });

  it("名前が無ければコードを出す", () => {
    const text = buildSummary({
      periodStart: "a",
      periodEnd: "b",
      body: null,
      hypotheses: [{ ...hyp("2026-12-08"), name: null }],
      holdings: [{ ...holding, name: null }],
    });
    expect(text).toContain("- 1111（検証中）: 割安");
    expect(text).toContain("- 1111: 損切りまで");
  });

  it("仮説・保有が無い、距離が計算できないときも文章にする", () => {
    const empty = buildSummary({
      periodStart: "a",
      periodEnd: "b",
      body: null,
      hypotheses: [],
      holdings: [{ ...holding, distance: null }],
    });
    expect(empty).toContain("（未記入）");
    expect(empty).toContain("- なし");
    expect(empty).toContain("距離は計算できません");
  });
});
