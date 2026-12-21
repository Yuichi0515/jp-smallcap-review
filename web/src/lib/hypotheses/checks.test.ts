import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  formatOku,
  formatPercent,
  formatYen,
  loadHypothesisChecks,
  VERDICT_LABELS,
} from "./checks";

const ID = "11111111-2222-3333-4444-555555555555";

function fakeSupabase(result: { data: unknown; error: unknown }) {
  const ops: [string, unknown[]][] = [];
  const client = {
    from(table: string) {
      ops.push(["from", [table]]);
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
  return { client: client as unknown as SupabaseClient, ops };
}

describe("判定の表示名", () => {
  it("on_track は「順調」、warning は「要注意」", () => {
    expect(VERDICT_LABELS.on_track).toBe("順調");
    expect(VERDICT_LABELS.warning).toBe("要注意");
  });
});

describe("formatPercent（伸びは % で小数 1 桁）", () => {
  it("0.05 は「+5.0%」、-0.125 は「-12.5%」", () => {
    expect(formatPercent(0.05)).toBe("+5.0%");
    expect(formatPercent(-0.125)).toBe("-12.5%");
  });
  it("null は「—」", () => {
    expect(formatPercent(null)).toBe("—");
  });
});

describe("formatOku（予想は億円で小数 1 桁）", () => {
  it("1.25 億円 → 「1.3 億円」の桁数で出す", () => {
    expect(formatOku(1_230_000_000)).toBe("12.3億円");
  });
  it("null は「—」", () => {
    expect(formatOku(null)).toBe("—");
  });
});

describe("formatYen（株価は円で 3 桁区切り）", () => {
  it("1234.5 は「1,235円」", () => {
    expect(formatYen(1234.5)).toBe("1,235円");
  });
  it("null は「—」", () => {
    expect(formatYen(null)).toBe("—");
  });
});

describe("loadHypothesisChecks", () => {
  it("その仮説の行を開示日の新しい順に読み、整えて返す", async () => {
    const { client, ops } = fakeSupabase({
      data: [
        {
          id: "a",
          disclosed_date: "2026-11-10",
          verdict: "warning",
          reasons: ["営業減益 -12.5%"],
          op_growth: -0.125,
          sales_growth: "0.05",
          forecast_op_before: 2_000_000_000,
          forecast_op_now: null,
          price_start: 1000,
          price_now: 780,
        },
      ],
      error: null,
    });
    const rows = await loadHypothesisChecks(client, ID);
    expect(ops).toContainEqual(["from", ["hypothesis_checks"]]);
    expect(ops).toContainEqual(["eq", ["hypothesis_id", ID]]);
    expect(ops).toContainEqual(["order", ["disclosed_date", { ascending: false }]]);
    expect(rows).toEqual([
      {
        id: "a",
        disclosedDate: "2026-11-10",
        verdict: "warning",
        reasons: ["営業減益 -12.5%"],
        opGrowth: -0.125,
        salesGrowth: 0.05,
        forecastOpBefore: 2_000_000_000,
        forecastOpNow: null,
        priceStart: 1000,
        priceNow: 780,
      },
    ]);
  });

  it("行が無ければ空の配列", async () => {
    const { client } = fakeSupabase({ data: [], error: null });
    expect(await loadHypothesisChecks(client, ID)).toEqual([]);
  });

  it("読めないときはエラーを投げる", async () => {
    const { client } = fakeSupabase({ data: null, error: { message: "boom" } });
    await expect(loadHypothesisChecks(client, ID)).rejects.toThrow("boom");
  });
});
