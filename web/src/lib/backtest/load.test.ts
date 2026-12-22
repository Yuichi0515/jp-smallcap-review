import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { formatResult, loadBacktests } from "./load";

function fakeSupabase(result: { data: unknown; error: unknown }) {
  const ops: [string, unknown[]][] = [];
  const tables: string[] = [];
  const client = {
    from(table: string) {
      tables.push(table);
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "eq", "order"]) {
        q[op] = (...args: unknown[]) => {
          ops.push([op, args]);
          return q;
        };
      }
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, ops, tables };
}

const horizon = {
  count: 3,
  avg_return: 0.021,
  win_rate: 0.5,
  avg_excess: null,
  avg_max_drawdown: null,
  worst_max_drawdown: -0.1,
};

describe("loadBacktests", () => {
  it("backtests を strategy で絞り、新しい順に読んで整える", async () => {
    const results = {
      train: { horizons: { "5": horizon } },
      test: { horizons: { "5": horizon } },
    };
    const { client, ops, tables } = fakeSupabase({
      data: [
        {
          id: "b1",
          strategy: "endo",
          condition_id: "c1",
          status: "done",
          train_from: "2026-01-01",
          train_to: "2026-06-30",
          test_from: "2026-07-01",
          test_to: "2026-12-21",
          results,
          error: null,
          requested_at: "2026-12-22T00:00:00+00:00",
          finished_at: "2026-12-22T00:05:00+00:00",
        },
        { id: "b2", status: "unknown" },
      ],
      error: null,
    });
    const rows = await loadBacktests(client, "endo");
    expect(tables).toEqual(["backtests"]);
    expect(ops).toContainEqual(["eq", ["strategy", "endo"]]);
    expect(ops).toContainEqual(["order", ["requested_at", { ascending: false }]]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "b1", status: "done", trainFrom: "2026-01-01" });
    expect(rows[0].results?.train.horizons["5"].avg_return).toBe(0.021);
  });
  it("読めなければ日本語のエラーで例外", async () => {
    const { client } = fakeSupabase({ data: null, error: { message: "x" } });
    await expect(loadBacktests(client, "endo")).rejects.toThrow("過去検証を読めませんでした");
  });
});

describe("formatResult", () => {
  it("% は小数 1 桁で符号をつける（0.021 →「+2.1%」）", () => {
    expect(formatResult(0.021, "percent")).toBe("+2.1%");
    expect(formatResult(-0.1, "percent")).toBe("-10.0%");
    expect(formatResult(0, "percent")).toBe("0.0%");
    expect(formatResult(-0.0001, "percent")).toBe("0.0%");
  });
  it("勝率は整数の %", () => {
    expect(formatResult(0.5, "rate")).toBe("50%");
    expect(formatResult(0.667, "rate")).toBe("67%");
  });
  it("null は「—」", () => {
    expect(formatResult(null, "percent")).toBe("—");
    expect(formatResult(null, "rate")).toBe("—");
  });
});
