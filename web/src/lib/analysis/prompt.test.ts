import { describe, expect, it } from "vitest";
import type { Holding } from "../plan/calc";
import {
  buildCompanySection,
  buildPlanSection,
  type PromptCompany,
  type PromptHypothesis,
} from "./prompt";

const empty: PromptCompany = {
  code: "4000",
  name: "テスト商事",
  picks: [],
  metrics: null,
  edinet: null,
  mergedReasons: null,
  shareholders: null,
  largeHoldings: [],
  tobDocs: [],
  prices: [],
  hypotheses: [],
};
// 会社のデータと資金の条件をつなげた文章を返す
const build = (over: { holdings?: Holding[] } = {}, company: Partial<PromptCompany> = {}) => {
  const c = { ...empty, ...company };
  return [
    buildCompanySection(c),
    buildPlanSection({ prices: c.prices, holdings: over.holdings ?? [] }),
  ].join("\n\n");
};
const holding = (code: string): Holding => ({ code, qty: 100, avg_cost: 1000 });

describe("同じ入力", () => {
  it("同じ入力なら同じ文章になる", () => {
    expect(build()).toBe(build());
  });
});

describe("会社のデータ", () => {
  it("値が無い項目は「不明」と書き、0 と書かない", () => {
    const t = build();
    expect(t).toContain("- 指標: 不明");
    expect(t).toContain("- EDINET の指標: 不明");
    expect(t).toContain("- 上場年数: 不明（判定: 不明）");
    expect(t).toContain("- 創業社長: 不明（判定: 不明）");
    expect(t).toContain("- 経営幹部の持株: 不明（判定: 不明）");
    expect(t).toContain("- 平均年齢: 不明（判定: 不明）");
    expect(t).toContain("- 上昇トレンドの判定: 不明（判定: 不明）");
    expect(t).toContain("### 大株主\n- 不明");
    expect(t).toContain("### 直近 20 営業日の終値\n- 不明");
  });

  it("指標の値が null の項目は 0 ではなく「不明」になる", () => {
    const t = build(
      {},
      {
        metrics: {
          metricDate: "2026-12-28",
          marketCap: null,
          per: null,
          pbr: 0,
          psr: null,
          dividendYield: null,
          payoutRatio: null,
          growthRate: null,
          opGrowth: null,
          avgTurnover20d: null,
          temperature: null,
          position52w: null,
          netCashUltimate: null,
          netCashRatio: null,
          kiyoharaLevel: null,
          flags: ["burning_cash"],
        },
      },
    );
    expect(t).toContain("PER: 不明、PBR: 0.00 倍");
    expect(t).toContain("- 時価総額: 不明");
    expect(t).toContain("- 警告: burning_cash");
  });

  it("会社名、コード、選ばれた戦略と順位とスコアを入れる", () => {
    const t = build({}, { picks: [{ strategy: "endo", rank: 2, score: 71.5 }] });
    expect(t).toContain("会社名: テスト商事");
    expect(t).toContain("コード: 4000");
    expect(t).toContain("遠藤流 2 位（スコア 71.5）");
  });

  it("将来性の項目は合流の選定理由から入れる", () => {
    const reasons = [
      { kind: "future", metric: "listed_years", value: 3.2, result: "当てはまる", points: 20 },
      { kind: "future", metric: "founder_active", value: true, result: "当てはまる", points: 25 },
      { kind: "future", metric: "owner_ratio", value: 0.12, result: "当てはまる", points: 15 },
      { kind: "future", metric: "average_age", value: null, result: "不明", points: 0 },
      {
        kind: "future",
        metric: "uptrend",
        value: { ma_gap_25d: 0.05, position_52w: 0.6 },
        result: "当てはまる",
        points: 20,
      },
    ];
    const t = build({}, { mergedReasons: reasons });
    expect(t).toContain("- 上場年数: 3.2 年（判定: 当てはまる）");
    expect(t).toContain("- 創業社長: はい（判定: 当てはまる）");
    expect(t).toContain("- 経営幹部の持株: 12.00%（判定: 当てはまる）");
    expect(t).toContain("- 平均年齢: 不明（判定: 不明）");
    expect(t).toContain("25 日線との差 5.00%、52 週の位置 60.00%");
  });

  it("終値は直近 20 営業日だけを古い順に入れる", () => {
    const prices = Array.from({ length: 25 }, (_, i) => ({
      date: `2026-12-${String(i + 1).padStart(2, "0")}`,
      close: 100 + i,
    }));
    const t = build({}, { prices: [...prices].reverse() });
    expect(t).not.toContain("2026-12-05: ");
    expect(t).toContain("2026-12-06: 105円");
    expect(t.indexOf("2026-12-06")).toBeLessThan(t.indexOf("2026-12-25"));
  });

  it("過去の仮説は新しい順に 5 件までで、状態も入れる", () => {
    const hypotheses: PromptHypothesis[] = Array.from({ length: 7 }, (_, i) => ({
      body: `仮説${i + 1}`,
      status: i === 6 ? "confirmed" : "open",
      createdDate: `2026-0${i + 1}-01`,
    }));
    const t = build({}, { hypotheses });
    expect(t).toContain("仮説7");
    expect(t).toContain("仮説3");
    expect(t).not.toContain("仮説2");
    expect(t).toContain("（当たり）仮説7");
    expect(t.indexOf("仮説7")).toBeLessThan(t.indexOf("仮説6"));
  });
});

describe("資金の条件", () => {
  it("保有が無いとき、予算は資金を同時保有の上限で割った額になる", () => {
    const t = build();
    expect(t).toContain("資金: 200,000円");
    expect(t).toContain("同時保有の上限: 5 銘柄");
    expect(t).toContain("今の保有数: 0 銘柄");
    expect(t).toContain("残りの資金: 200,000円");
    expect(t).toContain("この会社に使える予算: 40,000円");
    expect(t).toContain("損切りの上限: 取得価格から 20% 下");
  });

  it("保有が 5 銘柄のとき、予算は 0 円で追加できないと書く", () => {
    const holdings = ["1", "2", "3", "4", "5"].map(holding);
    const t = build({ holdings });
    expect(t).toContain("今の保有数: 5 銘柄（上限に達している）");
    expect(t).toContain("残りの資金: 0円");
    expect(t).toContain("この会社に使える予算: 0円（上限に達しているので追加できない）");
  });
});
