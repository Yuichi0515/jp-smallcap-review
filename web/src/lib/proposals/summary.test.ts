import { describe, expect, it } from "vitest";
import {
  aggregate,
  buildMonthlySummary,
  defaultMonth,
  formatRate,
  formatReturn,
  hitRate,
  isMonth,
  monthRange,
  INSTRUCTION,
  type MonthlySummaryInput,
  type SummaryCandidate,
} from "./summary";

function cand(over: Partial<SummaryCandidate>): SummaryCandidate {
  return {
    runDate: "2026-12-01",
    code: "1001",
    strategy: "kiyohara",
    conditionId: "c1",
    closeAtRun: 1000,
    closeAfter20: 1100,
    ...over,
  };
}

const conditions = [
  { id: "c1", strategy: "kiyohara" as const, version: 2, params: { per_max: 15 }, isActive: true },
  { id: "c0", strategy: "kiyohara" as const, version: 1, params: { per_max: 20 }, isActive: false },
  { id: "e1", strategy: "endo" as const, version: 1, params: { w: 0.5 }, isActive: true },
  { id: "m1", strategy: "merged" as const, version: 1, params: { w: 1 }, isActive: true },
];

describe("aggregate", () => {
  it("例: 1,000→1,100 と 1,000→900 の 2 件なら、平均リターン +0.0%、勝率 50%", () => {
    const [g] = aggregate([cand({}), cand({ code: "1002", closeAfter20: 900 })], conditions);
    expect(formatReturn(g.avgReturn)).toBe("+0.0%");
    expect(formatRate(g.winRate)).toBe("50%");
  });

  it("戦略と条件の版ごとに、延べ件数と銘柄数を出す", () => {
    const rows = aggregate(
      [
        cand({}),
        cand({ runDate: "2026-12-02" }),
        cand({ code: "1002", conditionId: "c0" }),
        cand({ code: "3001", strategy: "merged", conditionId: "m1" }),
        cand({ code: "2001", strategy: "endo", conditionId: "e1" }),
      ],
      conditions,
    );
    expect(rows.map((r) => [r.strategy, r.version, r.count, r.stocks])).toEqual([
      ["kiyohara", 1, 1, 1],
      ["kiyohara", 2, 2, 1],
      ["endo", 1, 1, 1],
      ["merged", 1, 1, 1],
    ]);
  });

  it("20 営業日後の終値が無い候補は平均と勝率から除き、全部無ければ「—」", () => {
    const [g] = aggregate([cand({ closeAfter20: null })], conditions);
    expect(g.count).toBe(1);
    expect(formatReturn(g.avgReturn)).toBe("—");
    expect(formatRate(g.winRate)).toBe("—");
    const [h] = aggregate([cand({}), cand({ code: "1002", closeAfter20: null })], conditions);
    expect(formatReturn(h.avgReturn)).toBe("+10.0%");
    expect(formatRate(h.winRate)).toBe("100%");
  });

  it("リターンが 0 のものは勝ちに数えない", () => {
    const [g] = aggregate([cand({ closeAfter20: 1000 })], conditions);
    expect(formatRate(g.winRate)).toBe("0%");
  });
});

describe("hitRate", () => {
  it("hit ÷ 判定済み。partial は分母にだけ入り、null は数えない", () => {
    expect(hitRate(["hit", "miss", "partial", null, "hit"])).toEqual({ judged: 4, rate: 0.5 });
  });
  it("判定済みが 0 件なら「—」", () => {
    const r = hitRate([null]);
    expect(r.rate).toBeNull();
    expect(formatRate(r.rate)).toBe("—");
  });
});

describe("buildMonthlySummary", () => {
  const input: MonthlySummaryInput = {
    month: "2026-12",
    candidates: [cand({}), cand({ code: "1002", closeAfter20: 900 })],
    verdicts: ["hit", "miss"],
    hypothesisCounts: { open: 3, confirmed: 1, rejected: 0, closed: 2 },
    conditions,
  };

  it("見出し、表、有効な条件の params、指示文の順に並べる", () => {
    const text = buildMonthlySummary(input);
    const i = [
      text.indexOf("月次の集計（2026-12）"),
      text.indexOf("| 戦略 |"),
      text.indexOf('"per_max": 15'),
      text.indexOf(INSTRUCTION),
    ];
    expect(i.every((n) => n >= 0)).toBe(true);
    expect([...i].sort((a, b) => a - b)).toEqual(i);
    expect(text.endsWith(INSTRUCTION)).toBe(true);
    expect(text).toContain("| 清原流 | v2 | 2 | 2 | +0.0% | 50% |");
    expect(text).toContain("見通しの的中率: 50%");
    expect(text).toContain("検証中 3 件");
  });

  it("有効でない条件の params は載せない", () => {
    expect(buildMonthlySummary(input)).not.toContain('"per_max": 20');
  });

  it("候補が無い月でも文章を作れる", () => {
    const text = buildMonthlySummary({ ...input, candidates: [], verdicts: [] });
    expect(text).toContain("見通しの的中率: —");
    expect(text).toContain(INSTRUCTION);
  });
});

describe("月の扱い", () => {
  it("初期値は前の月。12 月の間は今の月、1 月は前の年の 12 月", () => {
    expect(defaultMonth(new Date("2026-11-15T00:00:00Z"))).toBe("2026-09");
    expect(defaultMonth(new Date("2026-12-31T00:00:00Z"))).toBe("2026-10");
    expect(defaultMonth(new Date("2027-02-01T00:00:00Z"))).toBe("2026-12");
  });
  it("monthRange は月の初日と末日を返す（うるう年も）", () => {
    expect(monthRange("2026-12")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(monthRange("2026-02").end).toBe("2026-02-28");
    expect(monthRange("2028-02").end).toBe("2028-02-29");
  });
  it("isMonth は YYYY-MM だけ通す", () => {
    expect(isMonth("2026-12")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth(undefined)).toBe(false);
  });
});
