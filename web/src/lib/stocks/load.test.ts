import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { buildMetrics, buildPrices, loadStockDetail, summarizeForecasts } from "./load";

function fakeSupabase(results: Record<string, { data: unknown; error: unknown }>) {
  const calls: { table: string; ops: [string, unknown[]][] }[] = [];
  const client = {
    from(table: string) {
      const ops: [string, unknown[]][] = [];
      calls.push({ table, ops });
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(results[table]).then(res),
      };
      for (const op of ["select", "eq", "order", "limit"]) {
        q[op] = (...args: unknown[]) => {
          ops.push([op, args]);
          return q;
        };
      }
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const ok = (data: unknown) => ({ data, error: null });

describe("loadStockDetail", () => {
  it("存在しない銘柄コードでは null（画面で 404 にする）", async () => {
    const { client } = fakeSupabase({ stocks: ok([]) });
    expect(await loadStockDetail(client, "0000")).toBeNull();
  });

  it("銘柄、最新の指標、直近 120 日の終値（古い順）、見通しをまとめる", async () => {
    const { client, calls } = fakeSupabase({
      stocks: ok([{ code: "1111", name: "A社", market: "グロース" }]),
      metrics_daily: ok([{ metric_date: "2026-12-10", market_cap: "1.5e9", per: 10, flags: ["x"] }]),
      adjusted_prices: ok([
        { trade_date: "2026-12-10", close: 200 },
        { trade_date: "2026-12-09", close: "100" },
      ]),
      forecasts: ok([
        { horizon: "5d", due_date: "2026-12-20", range_low: 90, range_high: 110, verdict: null },
      ]),
    });
    const d = (await loadStockDetail(client, "1111"))!;
    expect(d).toMatchObject({ code: "1111", name: "A社", market: "グロース" });
    expect(d.metrics).toMatchObject({
      metricDate: "2026-12-10",
      marketCap: 1.5e9,
      per: 10,
      flags: ["x"],
    });
    expect(d.prices.map((p) => p.close)).toEqual([100, 200]);
    expect(d.pending).toEqual([
      { horizon: "5d", dueDate: "2026-12-20", rangeLow: 90, rangeHigh: 110 },
    ]);
    const price = calls.find((c) => c.table === "adjusted_prices")!;
    expect(price.ops).toContainEqual(["limit", [120]]);
    expect(price.ops).toContainEqual(["eq", ["code", "1111"]]);
  });

  it("読み込みに失敗したら例外にする", async () => {
    const { client } = fakeSupabase({ stocks: { data: null, error: { message: "boom" } } });
    await expect(loadStockDetail(client, "1111")).rejects.toThrow("boom");
  });
});

describe("buildMetrics", () => {
  it("行が無ければ null、値が無い列は null、flags が配列でなければ空", () => {
    expect(buildMetrics(undefined)).toBeNull();
    const m = buildMetrics({ metric_date: "2026-12-10", flags: null })!;
    expect(m.per).toBeNull();
    expect(m.flags).toEqual([]);
  });

  it("net_cash_as_of が 2026-06-30 のとき netCashAsOf は「2026-06-30」、無いとき null", () => {
    expect(buildMetrics({ metric_date: "2026-12-10", net_cash_as_of: "2026-06-30" })!.netCashAsOf).toBe(
      "2026-06-30",
    );
    expect(buildMetrics({ metric_date: "2026-12-10", net_cash_as_of: null })!.netCashAsOf).toBeNull();
    expect(buildMetrics({ metric_date: "2026-12-10" })!.netCashAsOf).toBeNull();
  });
});

describe("buildPrices", () => {
  it("終値が無い日を除き、古い順にする", () => {
    expect(
      buildPrices([
        { trade_date: "b", close: 2 },
        { trade_date: "a", close: null },
        { trade_date: "0", close: 1 },
      ]),
    ).toEqual([
      { date: "0", close: 1 },
      { date: "b", close: 2 },
    ]);
  });
});

describe("summarizeForecasts", () => {
  it("答え合わせ前は期日順、済みは時間軸ごとに件数と的中率（hit の割合）", () => {
    const { pending, stats } = summarizeForecasts([
      { horizon: "5d", due_date: "2026-12-20", verdict: null },
      { horizon: "1d", due_date: "2026-12-12", verdict: null },
      { horizon: "5d", due_date: "2026-11-01", verdict: "hit" },
      { horizon: "5d", due_date: "2026-11-02", verdict: "miss" },
      { horizon: "5d", due_date: "2026-11-03", verdict: "partial" },
      { horizon: "5d", due_date: "2026-11-04", verdict: "hit" },
      { horizon: "20d", due_date: "2026-11-05", verdict: "miss" },
    ]);
    expect(pending.map((p) => p.dueDate)).toEqual(["2026-12-12", "2026-12-20"]);
    expect(stats).toEqual([
      { horizon: "5d", total: 4, hits: 2, hitRate: 0.5 },
      { horizon: "20d", total: 1, hits: 0, hitRate: 0 },
    ]);
  });
});
