import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  activateVersion,
  buildPreview,
  listVersions,
  loadPreviewRows,
  PAGE_SIZE,
  saveVersion,
} from "./data";
import { DEFAULT_PARAMS, type StockRow } from "@/lib/screening/rules";

type Op = [string, unknown[]];
type Result = { data?: unknown; error?: unknown; count?: number };

/** from(table) ごとに、順番に返す結果を決めるだけの偽の Supabase。呼び出しは calls に残す。 */
function fakeSupabase(results: Record<string, Result[]>) {
  const calls: { table: string; ops: Op[] }[] = [];
  const client = {
    from(table: string) {
      const ops: Op[] = [];
      calls.push({ table, ops });
      const result = results[table].shift() ?? { data: [] };
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve({ error: null, ...result }).then(res),
      };
      for (const op of [
        "select", "eq", "neq", "lte", "order", "limit", "range", "insert", "update",
      ]) {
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

describe("listVersions", () => {
  it("/tuning に版番号、有効か、メモ、作成日時を出せる形で読む（新しい版から）", async () => {
    const { client, calls } = fakeSupabase({
      screening_conditions: [
        {
          data: [
            { id: "b", version: 2, is_active: false, note: "試し", created_at: "2026-01-02", params: {} },
            { id: "a", version: 1, is_active: true, note: null, created_at: "2026-01-01", params: {} },
          ],
        },
      ],
    });
    const v = await listVersions(client, "endo");
    expect(v.map((x) => [x.version, x.isActive, x.note, x.createdAt])).toEqual([
      [2, false, "試し", "2026-01-02"],
      [1, true, null, "2026-01-01"],
    ]);
    expect(calls[0].ops).toContainEqual(["eq", ["strategy", "endo"]]);
  });
});

describe("loadPreviewRows", () => {
  it("1,000 行を超える metrics_daily はページングして全件読む", async () => {
    const page1 = Array.from({ length: PAGE_SIZE }, (_, i) => ({ code: `c${i}` }));
    const { client, calls } = fakeSupabase({
      metrics_daily: [
        { data: [{ metric_date: "2026-05-01" }] },
        { data: page1 },
        { data: [{ code: "last" }] },
      ],
      stocks: [{ data: [] }],
      daily_prices: [{ data: [] }],
    });
    const { metricDate, rows } = await loadPreviewRows(client, [DEFAULT_PARAMS.universe]);
    expect(metricDate).toBe("2026-05-01");
    expect(rows).toHaveLength(PAGE_SIZE + 1);
    const ranges = calls.filter((c) => c.table === "metrics_daily").flatMap((c) => c.ops.filter((o) => o[0] === "range"));
    expect(ranges).toEqual([
      ["range", [0, 999]],
      ["range", [1000, 1999]],
    ]);
  });

  it("price_days は price_days 以外のユニバース条件を満たした銘柄だけ数える", async () => {
    const ok = { code: "ok", market_cap: "5000000000", avg_turnover_20d: "20000000", pbr: "1" };
    const small = { code: "ng", market_cap: "5000000000", avg_turnover_20d: "1", pbr: "1" };
    const { client, calls } = fakeSupabase({
      metrics_daily: [{ data: [{ metric_date: "2026-05-01" }] }, { data: [ok, small] }],
      stocks: [{ data: [{ code: "ok", market: "グロース" }, { code: "ng", market: "グロース" }] }],
      daily_prices: [{ data: [{ code: "ok", close: "500" }, { code: "ng", close: "500" }] }, { count: 80 }],
    });
    const { rows } = await loadPreviewRows(client, [DEFAULT_PARAMS.universe]);
    expect(rows.find((r) => r.code === "ok")?.price_days).toBe(80);
    expect(rows.find((r) => r.code === "ng")?.price_days).toBe(0);
    const counts = calls.filter((c) => c.table === "daily_prices" && c.ops.some((o) => o[0] === "lte"));
    expect(counts).toHaveLength(1);
    expect(counts[0].ops).toContainEqual(["eq", ["code", "ok"]]);
  });

  it("指標がまだ無ければ空を返す", async () => {
    const { client } = fakeSupabase({ metrics_daily: [{ data: [] }] });
    expect(await loadPreviewRows(client, [])).toEqual({ metricDate: null, rows: [] });
  });
});

describe("buildPreview", () => {
  const row = (code: string, ratio: number): StockRow => ({
    code, market: "グロース", close: 500, market_cap: 1e9, avg_turnover_20d: 5e7,
    price_days: 100, pbr: 1, net_cash_ratio: ratio, dividend_yield: 0.01,
  });
  const rows = [row("1001", 0.6), row("1002", 0.9), row("1003", 0.4)];

  it("該当数、候補、有効な版との入れ替わり（入る・外れる銘柄）を出す", () => {
    const active = { kiyohara: { min_net_cash_ratio: 0.8 } }; // 1002 だけ
    const edited = { kiyohara: { min_net_cash_ratio: 0.5 } }; // 1001, 1002
    const p = buildPreview("2026-05-01", rows, "kiyohara", edited, active);
    expect(p.universeCount).toBe(3);
    expect(p.candidates.map((c) => c.code).sort()).toEqual(["1001", "1002"]);
    expect(p.entered).toEqual(["1001"]);
    expect(p.left).toEqual([]);
    const back = buildPreview("2026-05-01", rows, "kiyohara", active, edited);
    expect(back.left).toEqual(["1001"]);
  });
});

describe("saveVersion", () => {
  it("version を 1 つ上げた新しい行を is_active = false で作り、メモを付ける", async () => {
    const { client, calls } = fakeSupabase({
      screening_conditions: [{ data: [{ version: 3 }] }, { data: null }],
    });
    expect(await saveVersion(client, "kiyohara", DEFAULT_PARAMS, " 試し ")).toBe(4);
    expect(calls[1].ops[0]).toEqual([
      "insert",
      [{ strategy: "kiyohara", version: 4, params: DEFAULT_PARAMS, is_active: false, note: "試し" }],
    ]);
  });

  it("版がまだ無ければ 1 から始める", async () => {
    const { client } = fakeSupabase({ screening_conditions: [{ data: [] }, { data: null }] });
    expect(await saveVersion(client, "endo", DEFAULT_PARAMS, "")).toBe(1);
  });

  it("保存に失敗したらエラーにする", async () => {
    const { client } = fakeSupabase({
      screening_conditions: [{ data: [] }, { error: { message: "boom" } }],
    });
    await expect(saveVersion(client, "endo", DEFAULT_PARAMS, "")).rejects.toThrow("boom");
  });
});

describe("activateVersion", () => {
  it("他の版を is_active = false にしてから、選んだ版を true にする", async () => {
    const { client, calls } = fakeSupabase({
      screening_conditions: [{ data: [{ id: "x" }] }, { data: null }, { data: null }],
    });
    await activateVersion(client, "endo", "x");
    expect(calls[1].ops).toContainEqual(["update", [{ is_active: false }]]);
    expect(calls[1].ops).toContainEqual(["neq", ["id", "x"]]);
    expect(calls[2].ops).toContainEqual(["update", [{ is_active: true }]]);
    expect(calls[2].ops).toContainEqual(["eq", ["id", "x"]]);
  });

  it("版が見つからなければ、他の版を無効にしない", async () => {
    const { client, calls } = fakeSupabase({ screening_conditions: [{ data: [] }] });
    await expect(activateVersion(client, "endo", "zzz")).rejects.toThrow("見つかりません");
    expect(calls).toHaveLength(1);
  });
});
