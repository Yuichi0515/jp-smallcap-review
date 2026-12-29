import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { buildEdinetView, loadEdinetMetrics } from "./edinet";

function fakeSupabase(result: { data: unknown; error: unknown }) {
  const ops: [string, unknown[]][] = [];
  const q: Record<string, unknown> = {
    then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
  };
  for (const op of ["select", "eq", "order", "limit"]) {
    q[op] = (...args: unknown[]) => {
      ops.push([op, args]);
      return q;
    };
  }
  const client = { from: () => q };
  return { client: client as unknown as SupabaseClient, ops };
}

const rowOf = (over: Record<string, unknown> = {}) => ({
  metric_date: "2026-12-18",
  nc_realistic: 1500000000,
  nc_ratio_realistic: 0.62,
  adjusted_per: 8.123,
  kiyohara_level: "realistic_0_5x",
  inventory_ratio: 0.1,
  edinet_flags: ["inventory_heavy"],
  owner_ratio: 0.35,
  balance_doc_id: "S100AAAA",
  holders_doc_id: "S100BBBB",
  ...over,
});

describe("loadEdinetMetrics", () => {
  it("銘柄 13010 の 2026-12-17 と 2026-12-18 の行があるとき、2026-12-18 の行が表示される", async () => {
    const { client, ops } = fakeSupabase({
      data: [rowOf(), rowOf({ metric_date: "2026-12-17" })],
      error: null,
    });
    const v = await loadEdinetMetrics(client, "13010");
    expect(v?.metricDate).toBe("2026-12-18");
    expect(ops).toContainEqual(["eq", ["code", "13010"]]);
    expect(ops).toContainEqual(["order", ["metric_date", { ascending: false }]]);
    expect(ops).toContainEqual(["limit", [1]]);
  });

  it("行が無い銘柄では null（画面は「まだ EDINET の指標がありません」）", async () => {
    const { client } = fakeSupabase({ data: [], error: null });
    expect(await loadEdinetMetrics(client, "9999")).toBeNull();
  });

  it("読み込みに失敗したときは null（画面はエラーにならない）", async () => {
    const { client } = fakeSupabase({ data: null, error: { message: "x" } });
    expect(await loadEdinetMetrics(client, "9999")).toBeNull();
  });
});

describe("buildEdinetView", () => {
  it("nc_realistic が 1500000000、nc_ratio_realistic が 0.62 のとき、「15億円」と「62.00%」が表示される", () => {
    const v = buildEdinetView(rowOf())!;
    expect(v.ncRealistic).toBe("15億円");
    expect(v.ncRatioRealistic).toBe("62.00%");
    expect(v.adjustedPer).toBe("8.12");
    expect(v.inventoryRatio).toBe("10.00%");
    expect(v.ownerRatio).toBe("35.00%");
    expect(v.balanceDocId).toBe("S100AAAA");
  });

  it("kiyohara_level が realistic_0_5x のとき、「現実的な 0.5 倍超え」と表示される", () => {
    expect(buildEdinetView(rowOf())!.kiyoharaLevel).toBe("現実的な 0.5 倍超え");
    expect(buildEdinetView(rowOf({ kiyohara_level: "other" }))!.kiyoharaLevel).toBe("other");
  });

  it("edinet_flags が inventory_heavy を含むとき、「棚卸資産が多い」と表示される", () => {
    expect(buildEdinetView(rowOf())!.flags).toEqual(["棚卸資産が多い"]);
    expect(buildEdinetView(rowOf({ edinet_flags: ["new_flag"] }))!.flags).toEqual(["new_flag"]);
  });

  it("net_cash_as_of が 2026-06-30 のとき netCashAsOf は「2026-06-30」、null のとき null になる", () => {
    expect(buildEdinetView(rowOf({ net_cash_as_of: "2026-06-30" }))!.netCashAsOf).toBe("2026-06-30");
    expect(buildEdinetView(rowOf({ net_cash_as_of: null }))!.netCashAsOf).toBeNull();
    expect(buildEdinetView(rowOf())!.netCashAsOf).toBeNull();
  });

  it("値が null の項目は「-」と表示される", () => {
    const v = buildEdinetView(
      rowOf({
        nc_realistic: null,
        nc_ratio_realistic: null,
        adjusted_per: null,
        kiyohara_level: null,
        inventory_ratio: null,
        owner_ratio: null,
        balance_doc_id: null,
        holders_doc_id: null,
      }),
    )!;
    expect(v).toMatchObject({
      ncRealistic: "-",
      ncRatioRealistic: "-",
      adjustedPer: "-",
      kiyoharaLevel: "-",
      inventoryRatio: "-",
      ownerRatio: "-",
      balanceDocId: "-",
      holdersDocId: "-",
    });
  });
});
