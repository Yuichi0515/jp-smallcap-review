import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { addDays, parseBuyPlan, readBuyPlan, saveBuyPlan, updatePlanStep } from "./draft";

const answer = (over: object = {}) =>
  `\`\`\`json\n${JSON.stringify({
    format: "jpsc-analysis-v1",
    verdict: "buy_now",
    confidence: 4,
    target_price: 1300,
    stop_price: null,
    buy_plan: {
      style: "steps",
      max_price: 1050,
      steps: [
        { when: "now", price: 0, ratio: 0.5, order: "market", valid_days: 7 },
        { when: "price_below", price: "900", ratio: 0.5, order: "limit" },
      ],
    },
    ...over,
  })}\n\`\`\``;
const draft = {
  confidence: 4,
  target: 1300,
  stop: null,
  maxPrice: 1050,
  steps: [
    { when: "now", price: null, ratio: 0.5, validDays: 7 },
    { when: "price_below", price: 900, ratio: 0.5, validDays: 14 },
  ],
};

describe("parseBuyPlan", () => {
  it("回答の JSON から計画を読む", () => expect(parseBuyPlan(answer())).toEqual(draft));
  it("監視、計画なし、JSON なしは null", () => {
    expect(parseBuyPlan(answer({ verdict: "watch" }))).toBeNull();
    expect(parseBuyPlan(answer({ buy_plan: null }))).toBeNull();
    expect(parseBuyPlan("今すぐ買う")).toBeNull();
  });
});

describe("readBuyPlan", () => {
  it("正しくない段階や割合、上限なし、多すぎる段階は null", () => {
    const step = { when: "price_below", price: 900, ratio: 0.5 };
    const run = (s: object, maxPrice: unknown = 1000) => readBuyPlan({ maxPrice, steps: [s] });
    expect(run(step)).not.toBeNull();
    expect(run({ ...step, price: null })).toBeNull();
    expect(run({ ...step, ratio: 1.1 })).toBeNull();
    expect(run({ ...step, when: "someday" })).toBeNull();
    expect(run(step, null)).toBeNull();
    expect(readBuyPlan({ maxPrice: 1000, steps: Array(6).fill(step) })).toBeNull();
  });
});

it("addDays は月をまたいで足す", () => expect(addDays("2027-01-25", 14)).toBe("2027-02-08"));

describe("saveBuyPlan", () => {
  const input = { hypothesisId: "h1", code: "11110", draft, today: "2027-01-01" };
  /** テーブルと操作ごとに決まった結果を返し、書き込みを記録する。 */
  function fake(o: { holding?: number; stepsError?: boolean } = {}) {
    const writes: [string, string, unknown][] = [];
    const from = (table: string) => {
      let op = "select";
      let holding = false;
      const result = () => {
        if (table === "adjusted_prices") return { data: [{ close: "1000" }], error: null };
        if (table === "plan_steps") return { error: o.stepsError ? { message: "x" } : null };
        if (op === "insert") return { data: [{ id: "new" }], error: null };
        if (holding) return { data: o.holding ? [{ code: "1", budget_jpy: o.holding }] : [], error: null };
        return { data: [{ id: "old" }], error: null };
      };
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res),
      };
      for (const m of ["select", "order", "limit", "in"]) q[m] = () => q;
      q.eq = (_: string, v: unknown) => ((holding ||= v === "holding"), q);
      for (const m of ["insert", "update", "delete"]) {
        q[m] = (v: unknown) => ((op = m), writes.push([table, m, v]), q);
      }
      return q;
    };
    return { client: { from } as unknown as SupabaseClient, writes };
  }

  it("平均価格で計画を、段階ごとに株数を保存し、前の計画を取りやめにする", async () => {
    const { client, writes } = fake();
    expect(await saveBuyPlan(client, input)).toEqual({ ok: true });
    expect(writes.map(([t, m]) => `${t}.${m}`)).toEqual(["plans.insert", "plan_steps.insert", "plans.update"]);
    expect(writes[0][2]).toMatchObject({ entry_price: 950, target_price: 1300, budget_jpy: 190000, status: "planned" });
    expect((writes[0][2] as { stop_loss_pct: number }).stop_loss_pct).toBeCloseTo(20, 6);
    expect(writes[1][2]).toMatchObject([
      { plan_id: "new", position: 1, when_kind: "now", qty: 100, order_kind: "market", valid_until: "2027-01-08" },
      { position: 2, when_kind: "price_below", price: 900, max_price: 1050, qty: 100, order_kind: "limit", valid_until: "2027-01-15" },
    ]);
  });
  it("残りの資金で買えない、または計画が正しくなければ保存しない", async () => {
    const full = fake({ holding: 199_900 });
    expect((await saveBuyPlan(full.client, input)).ok).toBe(false);
    expect(full.writes).toEqual([]);
    expect((await saveBuyPlan(fake().client, { ...input, draft: null })).ok).toBe(false);
  });
  it("段階を保存できなければ計画も消し、前の計画は残す", async () => {
    const { client, writes } = fake({ stepsError: true });
    expect((await saveBuyPlan(client, input)).ok).toBe(false);
    expect(writes.map(([t, m]) => `${t}.${m}`)).toEqual(["plans.insert", "plan_steps.insert", "plans.delete"]);
  });
});

describe("updatePlanStep", () => {
  const fake = (data: unknown[]) => {
    const q: Record<string, unknown> = {
      then: (res: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(res),
    };
    for (const op of ["from", "update", "eq", "select"]) q[op] = () => q;
    return q as unknown as SupabaseClient;
  };
  it("買った・取りやめだけを受け付け、対象が無ければエラー", async () => {
    expect(await updatePlanStep(fake([{ id: "s" }]), "s", "done")).toEqual({ ok: true });
    expect((await updatePlanStep(fake([{ id: "s" }]), "s", "waiting")).ok).toBe(false);
    expect((await updatePlanStep(fake([]), "s", "cancelled")).ok).toBe(false);
  });
});
