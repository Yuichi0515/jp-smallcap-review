import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadMonthlySummaryInput, pickCloses } from "./summary-data";

/** テーブル名ごとの結果を返す偽クライアント。呼んだ操作を記録する。 */
function fake(byTable: Record<string, { data?: unknown; error: unknown }>) {
  const calls: [string, string, unknown[]][] = [];
  const client = {
    from(table: string) {
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(byTable[table]).then(res),
      };
      for (const op of ["select", "order", "gte", "lte", "in", "range", "insert", "update"]) {
        q[op] = (...args: unknown[]) => {
          calls.push([table, op, args]);
          return q;
        };
      }
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe("pickCloses", () => {
  const days = Array.from({ length: 25 }, (_, i) => ({
    date: `2026-12-${String(i + 1).padStart(2, "0")}`,
    close: 100 + i,
  }));
  it("候補日の終値と、20 営業日後の終値を引く", () => {
    expect(pickCloses(days, "2026-12-01")).toEqual({ closeAtRun: 100, closeAfter20: 120 });
  });
  it("20 営業日たっていなければ null", () => {
    expect(pickCloses(days, "2026-12-10").closeAfter20).toBeNull();
  });
});

describe("loadMonthlySummaryInput", () => {
  it("5 つのテーブルを読み、書き込みはしない", async () => {
    const { client, calls } = fake({
      candidates: {
        data: [{ run_date: "2026-12-01", code: "1001", strategy: "endo", condition_id: "e1" }],
        error: null,
      },
      adjusted_prices: {
        data: [
          { code: "1001", trade_date: "2026-12-01", close: "1000" },
          ...Array.from({ length: 20 }, (_, i) => ({
            code: "1001",
            trade_date: `2027-01-${String(i + 1).padStart(2, "0")}`,
            close: i === 19 ? "1100" : "1000",
          })),
        ],
        error: null,
      },
      forecasts: { data: [{ verdict: "hit" }, { verdict: null }], error: null },
      hypotheses: {
        data: [{ status: "open" }, { status: "open" }, { status: "closed" }],
        error: null,
      },
      screening_conditions: {
        data: [{ id: "e1", strategy: "endo", version: 3, params: { a: 1 }, is_active: true }],
        error: null,
      },
    });
    const r = await loadMonthlySummaryInput(client, "2026-12");
    expect(r.candidates).toEqual([
      {
        runDate: "2026-12-01",
        code: "1001",
        strategy: "endo",
        conditionId: "e1",
        closeAtRun: 1000,
        closeAfter20: 1100,
      },
    ]);
    expect(r.verdicts).toEqual(["hit", null]);
    expect(r.hypothesisCounts).toEqual({ open: 2, confirmed: 0, rejected: 0, closed: 1 });
    expect(r.conditions[0]).toMatchObject({ id: "e1", version: 3, isActive: true });
    expect(calls.some(([, op]) => op === "insert" || op === "update")).toBe(false);
    expect(calls).toContainEqual(["candidates", "gte", ["run_date", "2026-12-01"]]);
    expect(calls).toContainEqual(["candidates", "lte", ["run_date", "2026-12-31"]]);
  });

  it("読めなければ、読めなかったものを示して失敗する", async () => {
    const { client } = fake({
      candidates: { data: null, error: { message: "boom" } },
    });
    await expect(loadMonthlySummaryInput(client, "2026-12")).rejects.toThrow(
      "候補を読めませんでした",
    );
  });
});
