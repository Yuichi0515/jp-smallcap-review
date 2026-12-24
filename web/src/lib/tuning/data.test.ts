import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS } from "@/lib/screening/rules";
import { loadConditionVersions, loadPreviewData } from "./data";

type Result = { data?: unknown; error?: { message: string } | null; count?: number };
type Op = [string, unknown[]];

/** from(table) ごとに順番に結果を返す偽の Supabase。呼び出しは calls に残す。 */
function fake(results: Record<string, Result[]>) {
  const calls: { table: string; ops: Op[] }[] = [];
  const client = {
    from(table: string) {
      const ops: Op[] = [];
      calls.push({ table, ops });
      const result = { data: null, error: null, ...results[table].shift()! };
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "eq", "lte", "order", "limit", "range"]) {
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

describe("loadConditionVersions", () => {
  it("戦略ごとの版を新しい順に読み、params を初期値で補う", async () => {
    const { client, calls } = fake({
      screening_conditions: [
        {
          data: [
            {
              id: "b",
              version: 2,
              params: { universe: { min_close: 200 } },
              is_active: true,
              note: "n",
              created_at: "2026-12-02",
            },
            { id: "a", version: 1, params: {}, is_active: false, note: null, created_at: "2026-12-01" },
          ],
        },
      ],
    });
    const v = await loadConditionVersions(client, "endo");
    expect(v.map((x) => [x.version, x.isActive])).toEqual([
      [2, true],
      [1, false],
    ]);
    expect(v[0].params.universe.min_close).toBe(200);
    expect(v[0].params.universe.markets).toEqual(DEFAULT_PARAMS.universe.markets);
    expect(v[1].params).toEqual(DEFAULT_PARAMS);
    const ops = calls[0].ops;
    expect(ops).toContainEqual(["eq", ["strategy", "endo"]]);
    expect(ops).toContainEqual(["order", ["version", { ascending: false }]]);
  });
});

describe("loadPreviewData", () => {
  const metric = (code: string, extra: Record<string, unknown> = {}) => ({
    code,
    market_cap: "5000000000",
    avg_turnover_20d: "50000000",
    pbr: "1.2",
    net_cash_ratio: "0.6",
    flags: [],
    ...extra,
  });

  it("営業日が無ければ空", async () => {
    const { client } = fake({ metrics_daily: [{ data: [] }] });
    expect(await loadPreviewData(client)).toEqual({ metricDate: null, rows: [], names: {} });
  });

  it("market、終値、price_days を付ける。price_days は他の条件を満たす銘柄だけ数える", async () => {
    const { client, calls } = fake({
      metrics_daily: [
        { data: [{ metric_date: "2026-12-10" }] },
        { data: [metric("1111"), metric("2222", { market_cap: "20000000000" })] },
      ],
      stocks: [
        {
          data: [
            { code: "1111", market: "グロース", name: "テスト工業" },
            { code: "2222", market: "グロース", name: null },
          ],
        },
      ],
      daily_prices: [
        {
          data: [
            { code: "1111", close: "500" },
            { code: "2222", close: "500" },
          ],
        },
        { count: 75 },
      ],
    });
    const { metricDate, rows, names } = await loadPreviewData(client);
    expect(metricDate).toBe("2026-12-10");
    // 受け入れ条件: 1111「テスト工業」の会社名を引ける。名前が無い銘柄は入らない
    expect(names).toEqual({ "1111": "テスト工業" });
    expect(rows[0]).toMatchObject({
      code: "1111",
      market: "グロース",
      close: 500,
      price_days: 75,
      pbr: 1.2,
      market_cap: 5e9,
    });
    expect(rows[1]).toMatchObject({ code: "2222", price_days: 0 });
    // 終値の読み込みと、条件を満たした 1 銘柄の日足の本数で、daily_prices は 2 回
    expect(calls.filter((c) => c.table === "daily_prices")).toHaveLength(2);
  });

  it("1,000 行ずつページングして全件読む", async () => {
    const big = { market_cap: "9000000000000" };
    const page1 = Array.from({ length: 1000 }, (_, i) => metric(`a${String(i).padStart(4, "0")}`, big));
    const page2 = [metric("b0000", big)];
    const { client, calls } = fake({
      metrics_daily: [{ data: [{ metric_date: "2026-12-10" }] }, { data: page1 }, { data: page2 }],
      stocks: [{ data: [] }],
      daily_prices: [{ data: [] }],
    });
    const { rows } = await loadPreviewData(client);
    expect(rows).toHaveLength(1001);
    const ranges = calls
      .filter((c) => c.table === "metrics_daily")
      .flatMap((c) => c.ops.filter((o) => o[0] === "range").map((o) => o[1]));
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });

  it("読めなければ例外", async () => {
    const { client } = fake({ metrics_daily: [{ error: { message: "boom" } }] });
    await expect(loadPreviewData(client)).rejects.toThrow("boom");
  });

  /** 日足の本数の問い合わせ（head）の同時数を数える偽の Supabase。 */
  function countingClient(codes: string[], failCode?: string) {
    const stat = { inFlight: 0, max: 0 };
    const client = {
      from(table: string) {
        let head = false;
        let code = "";
        let metricDateQuery = false;
        const q: Record<string, unknown> = {
          select: (_c: string, opts?: { head?: boolean }) => {
            head = opts?.head === true;
            return q;
          },
          eq: (col: string, v: string) => {
            if (col === "code") code = v;
            return q;
          },
          lte: () => q,
          order: () => q,
          limit: () => {
            metricDateQuery = true;
            return q;
          },
          range: () => q,
          then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
            let result: Record<string, unknown>;
            if (table === "metrics_daily" && metricDateQuery) {
              result = { data: [{ metric_date: "2026-12-10" }], error: null };
            } else if (table === "metrics_daily") {
              result = {
                data: codes.map((c) => ({
                  code: c,
                  market_cap: "5000000000",
                  avg_turnover_20d: "50000000",
                  pbr: "1.2",
                  net_cash_ratio: "0.6",
                  flags: [],
                })),
                error: null,
              };
            } else if (table === "daily_prices" && head) {
              stat.inFlight += 1;
              stat.max = Math.max(stat.max, stat.inFlight);
              return new Promise((r) => setTimeout(r, 1))
                .then(() => {
                  stat.inFlight -= 1;
                  return code === failCode
                    ? { error: { message: "late" }, count: null }
                    : { error: null, count: Number(code) };
                })
                .then(res, rej);
            } else if (table === "stocks") {
              result = { data: codes.map((c) => ({ code: c, market: "グロース" })), error: null };
            } else if (table === "daily_prices") {
              result = { data: codes.map((c) => ({ code: c, close: "500" })), error: null };
            } else {
              result = { data: [], error: null };
            }
            return Promise.resolve(result).then(res, rej);
          },
        };
        return q;
      },
    };
    return { client: client as unknown as SupabaseClient, stat };
  }

  it("日足の本数の問い合わせは最大 20 件まで同時に行い、45 件すべてが正しい銘柄に入る", async () => {
    const codes = Array.from({ length: 45 }, (_, i) => String(1000 + i));
    const { client, stat } = countingClient(codes);
    const { rows } = await loadPreviewData(client);
    expect(stat.max).toBe(20);
    expect(rows.map((r) => r.code)).toEqual(codes);
    expect(rows.map((r) => r.price_days)).toEqual(codes.map(Number));
  });

  it("本数の読み込みが 1 件でも失敗したら、今と同じ文面の例外になる", async () => {
    const codes = Array.from({ length: 30 }, (_, i) => String(1000 + i));
    const { client } = countingClient(codes, "1025");
    await expect(loadPreviewData(client)).rejects.toThrow("日足の本数を読めませんでした: late");
  });
});
