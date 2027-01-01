import { describe, expect, it } from "vitest";
import type { HoldingRow } from "../home/load";
import { readConditions } from "../hypotheses/conditions";
import { buildReviewPrompt, readReviewAnswer, type ReviewTarget } from "./ai-prompt";

const ID = "11111111-1111-4111-8111-111111111111";
const row: HoldingRow = {
  code: "11110",
  name: "テスト",
  amount: 100000,
  entry: 1000,
  profit: { qty: 100, profitYen: 10000, profitRate: 0.1 },
  close: 1100,
  stop: 800,
  target: 1300,
  distance: null,
  history: [],
  hypothesis: null,
};
const target = (over: Partial<ReviewTarget> = {}): ReviewTarget => ({
  hypothesis: {
    id: ID,
    code: "11110",
    name: "テスト",
    body: "現金が多く\n割安",
    status: "open",
    createdDate: "2027-01-04",
    conditions: readConditions({
      catalyst: "増配",
      judge_on: "2027-02-26",
      win_checks: [{ metric: "price", op: ">=", value: 1300 }],
      lose_checks: [{ metric: "op_growth", op: "<=", value: -0.1 }],
    }),
  },
  price: { start: 1000, now: 1100, rate: 0.1 },
  splitFactor: 1,
  checks: [],
  plan: { row, holding: true },
  steps: [],
  ...over,
});
const build = (targets: ReviewTarget[], otherHoldings: HoldingRow[] = []) =>
  buildReviewPrompt({ periodStart: "2027-01-04", periodEnd: "2027-01-08", targets, otherHoldings, previous: null });

describe("buildReviewPrompt", () => {
  it("仮説、条件、株価、計画を並べる", () => {
    const p = build([target()]);
    for (const s of [
      "2027-01-04 〜 2027-01-08",
      `hypothesis_id: ${ID}`,
      "なぜ有望か: 現金が多く 割安",
      "何がきっかけで上がるか: 増配",
      "一番の不安: 未記入",
      "当たりの数字の条件: 株価が 1,300 円以上",
      "外れの数字の条件: 営業増益率が -10% 以下",
      "仮説を立てた日 1,000円 → 今 1,100円（+10.0%）",
      "保有中",
      "損切りライン: 800円、目標: 1,300円",
      "アプリにはまだ無い",
    ]) {
      expect(p).toContain(s);
    }
    expect(p).not.toContain("株式分割か併合があった");
  });
  it("仮説の後に分割があれば、株価の条件を今の基準に直して注意を書く", () => {
    const p = build([target({ splitFactor: 0.5 })]);
    expect(p).toContain("株価が 650 円以上");
    expect(p).toContain("営業増益率が -10% 以下");
    expect(p).toContain("0.5 倍すると今の基準");
  });
  it("仮説の無い保有、計画の無い仮説、対象なしを書き分ける", () => {
    expect(build([], [row])).toContain("テスト（仮説の記録なし）");
    expect(build([target({ plan: null, price: null })])).toContain("- 売買: 計画なし");
    expect(build([])).toContain("## 振り返る会社\n- なし");
  });
  it("前回の、次に確かめることを渡す", () => {
    const previous = {
      items: [{ code: "11110", hypothesisId: ID, state: "at_risk", action: "revise", reason: "", nextCheck: "増配" }],
      lessons: ["急がない"],
    } as const;
    const p = buildReviewPrompt({
      periodStart: "2027-01-04",
      periodEnd: "2027-01-08",
      targets: [],
      otherHoldings: [],
      previous: { items: [...previous.items], lessons: [...previous.lessons] },
    });
    expect(p).toContain("11110: 黄信号、計画か条件を直す。次に確かめること: 増配");
    expect(p).toContain("学んだこと: 急がない");
  });
});

describe("readReviewAnswer", () => {
  const answer = (o: object) => `本文\n\`\`\`json\n${JSON.stringify({ format: "jpsc-review-v1", ...o })}\n\`\`\``;
  const item = { code: "11110", hypothesis_id: ID, state: "at_risk", action: "revise", reason: "r", next_check: "n" };
  it("会社ごとの結果と学びを読む", () => {
    expect(readReviewAnswer(answer({ items: [item], lessons: ["a", " ", 1] }))).toEqual({
      items: [{ code: "11110", hypothesisId: ID, state: "at_risk", action: "revise", reason: "r", nextCheck: "n" }],
      lessons: ["a"],
    });
  });
  it("正しくない行は飛ばし、仮説の id が正しくなければ null にする", () => {
    const items = [{ ...item, state: "toString" }, { ...item, action: "hold" }, { ...item, code: "../x" }, null, { ...item, hypothesis_id: "x" }];
    expect(readReviewAnswer(answer({ items }))?.items.map((i) => i.hypothesisId)).toEqual([null]);
  });
  it("JSON が無い、形式が違う、中身が空なら null", () => {
    expect(readReviewAnswer(null)).toBeNull();
    expect(readReviewAnswer("順調です")).toBeNull();
    expect(readReviewAnswer(answer({ format: "jpsc-analysis-v1", items: [item] }))).toBeNull();
    expect(readReviewAnswer(answer({ items: [] }))).toBeNull();
  });
});
