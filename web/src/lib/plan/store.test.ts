import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadAvgVolume, loadHoldings, savePlan } from "./store";

const ID = "11111111-2222-3333-4444-555555555555";

type Result = { data: unknown; error: unknown };

/** 「テーブル」または「テーブル:insert」ごとに結果を返す偽の Supabase。呼ばれた操作を記録する。 */
function fake(results: Record<string, Result>) {
  const ops: [string, string, unknown[]][] = [];
  const client = {
    from(table: string) {
      let key = table;
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) =>
          Promise.resolve(results[key] ?? { data: [], error: null }).then(res),
      };
      for (const op of ["select", "insert", "eq", "order", "limit"]) {
        q[op] = (...args: unknown[]) => {
          ops.push([table, op, args]);
          if (op === "insert") key = `${table}:insert`;
          return q;
        };
      }
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, ops };
}

const holdingRows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ code: `100${i}`, budget_jpy: 30000 }));

describe("loadHoldings", () => {
  it("status = 'holding' の plans を読み、金額は budget_jpy を使う", async () => {
    const { client, ops } = fake({
      plans: {
        data: [
          { code: "1001", budget_jpy: "30000" },
          { code: "1002", budget_jpy: null },
        ],
        error: null,
      },
    });
    expect(await loadHoldings(client)).toEqual([
      { code: "1001", qty: 1, avg_cost: 30000 },
      { code: "1002", qty: 1, avg_cost: 0 },
    ]);
    expect(ops).toContainEqual(["plans", "eq", ["status", "holding"]]);
  });
  it("読み込みエラーは例外にする", async () => {
    const { client } = fake({ plans: { data: null, error: { message: "boom" } } });
    await expect(loadHoldings(client)).rejects.toThrow();
  });
});

describe("loadAvgVolume", () => {
  it("直近 20 日の出来高の平均を返す", async () => {
    const { client, ops } = fake({
      adjusted_prices: { data: [{ volume: 1000 }, { volume: "3000" }], error: null },
    });
    expect(await loadAvgVolume(client, "1001")).toBe(2000);
    expect(ops).toContainEqual(["adjusted_prices", "limit", [20]]);
  });
  it("日足が無ければ null", async () => {
    const { client } = fake({ adjusted_prices: { data: [], error: null } });
    expect(await loadAvgVolume(client, "1001")).toBeNull();
  });
});

describe("savePlan", () => {
  const base = { hypothesisId: ID, code: "1001", entry: "1000", target: "" };

  it("planned で保存する。金額は株数 × 想定エントリー価格", async () => {
    const { client, ops } = fake({});
    expect(await savePlan(client, base)).toEqual({ ok: true });
    const ins = ops.find((o) => o[1] === "insert");
    expect(ins?.[2][0]).toEqual({
      hypothesis_id: ID,
      code: "1001",
      entry_price: 1000,
      stop_loss_pct: 20,
      target_price: null,
      budget_jpy: 200000,
      status: "planned",
    });
  });
  it("保有が 5 銘柄のときは保存せず、上限のメッセージを返す", async () => {
    const { client, ops } = fake({ plans: { data: holdingRows(5), error: null } });
    expect(await savePlan(client, base)).toEqual({
      ok: false,
      error: "同時保有の上限です。先に手仕舞う銘柄を選んでください",
    });
    expect(ops.some((o) => o[1] === "insert")).toBe(false);
  });
  it("入力が正しくないときは DB に触れずエラーにする", async () => {
    for (const bad of [
      { ...base, entry: "" },
      { ...base, entry: "-1" },
      { ...base, entry: "abc" },
      { ...base, target: "0" },
      { ...base, hypothesisId: "x" },
    ]) {
      const { client, ops } = fake({});
      expect((await savePlan(client, bad)).ok).toBe(false);
      expect(ops).toEqual([]);
    }
  });
  it("予算内で 1 株も買えないときは保存しない", async () => {
    const { client, ops } = fake({});
    expect((await savePlan(client, { ...base, entry: "250000" })).ok).toBe(false);
    expect(ops.some((o) => o[1] === "insert")).toBe(false);
  });
  it("DB のエラーは内部の詳細を出さずエラーにする", async () => {
    const { client } = fake({ "plans:insert": { data: null, error: { message: "secret" } } });
    const r = await savePlan(client, base);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("secret");
  });
});
