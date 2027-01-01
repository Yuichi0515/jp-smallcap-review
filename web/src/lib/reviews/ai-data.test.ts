import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadReviewTargets, reviewPeriod, saveAiReview, todayJst } from "./ai-data";

const ID = "11111111-1111-4111-8111-111111111111";
const review = (periodEnd: string, aiResult: string | null = "a") =>
  ({ id: periodEnd, periodStart: "2026-12-01", periodEnd, body: null, aiResult });

/** 表ごとに決まった行を返す偽物。呼び出しは calls に残す。 */
function fake(tables: Record<string, unknown[]>, error: unknown = null) {
  const calls: [string, string, unknown[]][] = [];
  const from = (table: string) => {
    const q: unknown = new Proxy(
      {},
      {
        get: (_t, op: string) =>
          op === "then"
            ? (res: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error }).then(res)
            : (...args: unknown[]) => {
                calls.push([table, op, args]);
                return q;
              },
      },
    );
    return q;
  };
  return { client: { from } as unknown as SupabaseClient, calls };
}

describe("期間", () => {
  it("今日は日本時間で決める", () => {
    expect(todayJst(new Date("2027-01-07T15:00:00Z"))).toBe("2027-01-08");
  });
  it("前回の終わりから今日まで。はじめては 7 日前から", () => {
    expect(reviewPeriod([], "2027-01-08")).toEqual({ start: "2027-01-01", end: "2027-01-08" });
    // 未来の日付と、答えを貼っていない振り返りは使わない
    const rows = [review("2027-01-10"), review("2027-01-07", null), review("2027-01-02"), review("2026-12-25")];
    expect(reviewPeriod(rows, "2027-01-08").start).toBe("2027-01-02");
  });
});

describe("loadReviewTargets", () => {
  const stock = { code: "11110", body: "割安", created_at: "2026-12-20T00:00:00Z", stocks: { name: "テスト" } };
  const hypothesis = (id: string, status: string) => ({ ...stock, id, status });
  it("検証中の仮説だけを、分割の係数と一緒に読む", async () => {
    const { client, calls } = fake({
      hypotheses: [hypothesis(ID, "open"), hypothesis("x", "closed")],
      stock_splits: [{ factor: "0.5" }, { factor: 0.5 }],
      adjusted_prices: [{ close: 1000 }],
    });
    const r = await loadReviewTargets(client, "2027-01-08");
    expect(r.targets.map((t) => [t.hypothesis.id, t.splitFactor, t.plan])).toEqual([[ID, 0.25, null]]);
    expect(r.otherHoldings).toEqual([]);
    expect(calls).toContainEqual(["stock_splits", "gt", ["ex_date", "2026-12-20"]]);
  });
});

describe("saveAiReview", () => {
  it("本文なしで、期間と答えを保存する", async () => {
    const { client, calls } = fake({});
    expect(await saveAiReview(client, [review("2027-01-02")], "2027-01-08", " 答え ")).toEqual({ ok: true });
    const row = { period_start: "2027-01-02", period_end: "2027-01-08", body: null, ai_result: "答え" };
    expect(calls).toContainEqual(["reviews", "insert", [row]]);
  });
  it("空の答えは保存せず、DB の失敗はエラーを返す", async () => {
    const { client, calls } = fake({}, { message: "x" });
    expect((await saveAiReview(client, [], "2027-01-08", " ")).ok).toBe(false);
    expect(calls).toEqual([]);
    expect((await saveAiReview(client, [], "2027-01-08", "a")).ok).toBe(false);
  });
});
