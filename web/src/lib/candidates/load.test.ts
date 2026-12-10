import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { buildRows, loadCandidates, parseStrategy } from "./load";

type Op = [string, unknown[]];

/** from(table) ごとに、順番に返す結果を決めるだけの偽の Supabase。呼び出しは calls に残す。 */
function fakeSupabase(results: Record<string, { data: unknown; error: unknown }[]>) {
  const calls: { table: string; ops: Op[] }[] = [];
  const client = {
    from(table: string) {
      const ops: Op[] = [];
      calls.push({ table, ops });
      const result = results[table].shift()!;
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "eq", "in", "order", "limit"]) {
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

describe("parseStrategy", () => {
  it("endo だけ遠藤流、それ以外は清原流（URL の ?strategy= を読む）", () => {
    expect(parseStrategy("endo")).toBe("endo");
    expect(parseStrategy("kiyohara")).toBe("kiyohara");
    expect(parseStrategy("x")).toBe("kiyohara");
    expect(parseStrategy(undefined)).toBe("kiyohara");
    expect(parseStrategy(["endo"])).toBe("kiyohara");
  });
});

describe("buildRows", () => {
  it("順位の昇順に並べ、指標と銘柄名を合わせる", () => {
    const rows = buildRows(
      [
        { code: "2222", score: 3, rank: 2, reasons: [], stocks: { name: "B社" } },
        { code: "1111", score: 5, rank: 1, reasons: [{ metric: "pbr" }], stocks: [{ name: "A社" }] },
        { code: "3333", score: 1, rank: null, reasons: [], stocks: null },
      ],
      [
        {
          code: "1111",
          market_cap: 1.5e9,
          avg_turnover_20d: 2e7,
          kiyohara_level: "A",
          temperature: "warm",
        },
      ],
    );
    expect(rows.map((r) => r.code)).toEqual(["1111", "2222", "3333"]);
    expect(rows[0]).toMatchObject({
      name: "A社",
      marketCap: 1.5e9,
      avgTurnover20d: 2e7,
      kiyoharaLevel: "A",
      temperature: "warm",
    });
    expect(rows[1].marketCap).toBeNull();
    expect(rows[2].name).toBeNull();
  });
});

describe("loadCandidates", () => {
  it("戦略ごとに最新の run_date の候補を順位順に取り、同じ日の指標を合わせる", async () => {
    const { client, calls } = fakeSupabase({
      candidates: [
        { data: [{ run_date: "2026-12-09" }], error: null },
        {
          data: [{ code: "1111", score: "5", rank: 1, reasons: [], stocks: { name: "A社" } }],
          error: null,
        },
      ],
      metrics_daily: [
        {
          data: [
            {
              code: "1111",
              market_cap: "1000000000",
              avg_turnover_20d: 5e7,
              kiyohara_level: "S",
              temperature: "hot",
            },
          ],
          error: null,
        },
      ],
    });
    const res = await loadCandidates(client, "endo");
    expect(res.runDate).toBe("2026-12-09");
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toMatchObject({ code: "1111", score: 5, marketCap: 1e9, kiyoharaLevel: "S" });
    expect(calls[0].ops).toContainEqual(["eq", ["strategy", "endo"]]);
    expect(calls[0].ops).toContainEqual(["order", ["run_date", { ascending: false }]]);
    expect(calls[1].ops).toContainEqual(["eq", ["run_date", "2026-12-09"]]);
    expect(calls[1].ops).toContainEqual(["order", ["rank", { ascending: true }]]);
    expect(calls[2].ops).toContainEqual(["eq", ["metric_date", "2026-12-09"]]);
  });

  it("候補が 0 件なら runDate は null で行は空（未実行）", async () => {
    const { client } = fakeSupabase({ candidates: [{ data: [], error: null }] });
    expect(await loadCandidates(client, "kiyohara")).toEqual({ runDate: null, rows: [] });
  });

  it("読み込みに失敗したら例外にする", async () => {
    const { client } = fakeSupabase({
      candidates: [{ data: null, error: { message: "boom" } }],
    });
    await expect(loadCandidates(client, "kiyohara")).rejects.toThrow("boom");
  });
});
