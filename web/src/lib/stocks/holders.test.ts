import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  buildLargeHoldingViews,
  buildShareholdersView,
  loadLargeHoldings,
  loadShareholders,
} from "./holders";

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
  return { client: { from: () => q } as unknown as SupabaseClient, ops };
}

const sh = (over: Record<string, unknown> = {}) => ({
  as_of: "2026-03-31",
  rank: 1,
  holder_name: "山田 太郎",
  shares: 1000000,
  ratio: 0.0712,
  is_officer: false,
  officer_title: null,
  ...over,
});

const lh = (i: number, over: Record<string, unknown> = {}) => ({
  doc_id: `S${i}`,
  filer_name: `提出者${i}`,
  ratio: 0.0712,
  ratio_prev: 0.05,
  purpose: "純投資",
  filed_at: new Date(Date.UTC(2026, 0, i)).toISOString(),
  is_activist: false,
  ...over,
});

describe("大株主", () => {
  it("銘柄 13010 に as_of が 2025-03-31 と 2026-03-31 の行があるとき、2026-03-31 の行だけが表示される", async () => {
    const { client, ops } = fakeSupabase({
      data: [sh(), sh({ as_of: "2025-03-31", holder_name: "古い人" })],
      error: null,
    });
    const v = await loadShareholders(client, "13010");
    expect(v?.asOf).toBe("2026-03-31");
    expect(v?.rows.map((r) => r.name)).toEqual(["山田 太郎"]);
    expect(ops).toContainEqual(["eq", ["code", "13010"]]);
  });

  it("rank が 2、1、null の行は、1、2、null の順に並ぶ", () => {
    const v = buildShareholdersView([
      sh({ rank: 2, holder_name: "B" }),
      sh({ rank: 1, holder_name: "A" }),
      sh({ rank: null, holder_name: "N" }),
    ]);
    expect(v?.rows.map((r) => r.name)).toEqual(["A", "B", "N"]);
  });

  it("is_officer が true、officer_title が「代表取締役社長」の行に、「役員」と「代表取締役社長」が表示される", () => {
    const v = buildShareholdersView([sh({ is_officer: true, officer_title: "代表取締役社長" })]);
    expect(v?.rows[0].isOfficer).toBe(true);
    expect(v?.rows[0].officerTitle).toBe("代表取締役社長");
  });

  it("ratio が 0.0712 のとき「7.12%」と表示される", () => {
    expect(buildShareholdersView([sh()])?.rows[0].ratio).toBe("7.12%");
  });

  it("行が無いときは null（画面は「まだ大株主のデータがありません」）", async () => {
    const { client } = fakeSupabase({ data: [], error: null });
    expect(await loadShareholders(client, "9999")).toBeNull();
    const e = fakeSupabase({ data: null, error: { message: "x" } });
    expect(await loadShareholders(e.client, "9999")).toBeNull();
  });
});

describe("大量保有報告", () => {
  it("large_holdings が 12 件あるとき、提出日の新しい 10 件だけが表示される", () => {
    const rows = Array.from({ length: 12 }, (_, i) => lh(i + 1));
    const v = buildLargeHoldingViews(rows);
    expect(v).toHaveLength(10);
    expect(v[0].docId).toBe("S12");
    expect(v[9].docId).toBe("S3");
  });

  it("DB には filed_at の降順と limit 10 を頼む", async () => {
    const { client, ops } = fakeSupabase({ data: [], error: null });
    await loadLargeHoldings(client, "13010");
    expect(ops).toContainEqual(["order", ["filed_at", { ascending: false }]]);
    expect(ops).toContainEqual(["limit", [10]]);
  });

  it("filed_at が 2026-12-17T16:30:00Z の行の提出日は「2026-12-18」と表示される（日本時間）", () => {
    const v = buildLargeHoldingViews([lh(1, { filed_at: "2026-12-17T16:30:00Z" })]);
    expect(v[0].filedDate).toBe("2026-12-18");
  });

  it("is_activist が true の行は isActivist が true になり、割合は % で出る", () => {
    const v = buildLargeHoldingViews([lh(1, { is_activist: true }), lh(2)]);
    expect(v.find((r) => r.docId === "S1")?.isActivist).toBe(true);
    expect(v.find((r) => r.docId === "S2")?.isActivist).toBe(false);
    expect(v[0].ratio).toBe("7.12%");
    expect(v[0].ratioPrev).toBe("5.00%");
  });

  it("行が無いときは空（画面は「大量保有報告はありません」）", async () => {
    const { client } = fakeSupabase({ data: [], error: null });
    expect(await loadLargeHoldings(client, "9999")).toEqual([]);
    const e = fakeSupabase({ data: null, error: { message: "x" } });
    expect(await loadLargeHoldings(e.client, "9999")).toEqual([]);
  });
});
