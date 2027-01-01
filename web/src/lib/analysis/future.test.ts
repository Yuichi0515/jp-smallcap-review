import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadFutureReasons } from "./future";

function fake(tables: Record<string, { data?: unknown; error: unknown }>): SupabaseClient {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(tables[table] ?? { data: [], error: null }).then(res),
      };
      for (const op of ["select", "eq", "order", "limit"]) q[op] = () => q;
      return q;
    },
  } as unknown as SupabaseClient;
}

const metrics = { data: [{ metric_date: "2026-12-30", ma_gap_25d: "0.05", position_52w: 0.4 }], error: null };

describe("loadFutureReasons", () => {
  it("書類と指標から、5 項目の値と当てはまりを出す", async () => {
    const r = await loadFutureReasons(
      fake({
        metrics_daily: metrics,
        metrics_edinet_daily: { data: [{ owner_ratio: 0.2 }], error: null },
        company_profiles: {
          data: [
            { listed_on: null, founder_active: true, average_age: "37.2" },
            { listed_on: "2021-12-30", founder_active: false, average_age: 50 },
          ],
          error: null,
        },
      }),
      "99310",
    );
    const by = Object.fromEntries((r ?? []).map((x) => [x.metric, x]));
    // 上場日だけは前の書類から、ほかは最新の書類から取る。1,826 日 / 365.25 は 5 年を少し下回る
    expect(by.listed_years.value).toBeCloseTo(1826 / 365.25, 6);
    expect(by.listed_years.result).toBe("当てはまる");
    expect(by.founder_active).toMatchObject({ value: true, result: "当てはまる" });
    expect(by.owner_ratio).toMatchObject({ value: 0.2, result: "当てはまる" });
    expect(by.average_age).toMatchObject({ value: 37.2, result: "当てはまる" });
    expect(by.uptrend).toMatchObject({ value: { ma_gap_25d: 0.05, position_52w: 0.4 }, result: "当てはまらない" });
  });
  it("書類が無い項目は「不明」、有効な条件があればそのしきい値を使う", async () => {
    const r = await loadFutureReasons(
      fake({
        metrics_daily: metrics,
        screening_conditions: {
          data: [{ params: { merged: { future: { uptrend: { min_position_52w: 0.3 } } } } }],
          error: null,
        },
      }),
      "99310",
    );
    const by = Object.fromEntries((r ?? []).map((x) => [x.metric, x.result]));
    expect(by).toEqual({
      listed_years: "不明",
      founder_active: "不明",
      owner_ratio: "不明",
      average_age: "不明",
      uptrend: "当てはまる",
    });
  });
  it("指標が無ければ null、読めなければ例外", async () => {
    expect(await loadFutureReasons(fake({}), "99310")).toBeNull();
    await expect(
      loadFutureReasons(fake({ metrics_daily: { data: null, error: { message: "x" } } }), "99310"),
    ).rejects.toThrow("将来性の項目を読めませんでした");
  });
});
