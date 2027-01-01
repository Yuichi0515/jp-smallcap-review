import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { addCompany, loadManualCompanies, removeCompany, searchCompanies } from "./manual";

type Result = { data?: unknown; error: unknown };

/** テーブル（または関数）ごとに結果を返す偽の Supabase。呼ばれた操作を記録する。 */
function fake(results: Record<string, Result>) {
  const ops: [string, string, unknown[]][] = [];
  const query = (name: string) => {
    const q: Record<string, unknown> = {
      then: (res: (v: unknown) => unknown) => Promise.resolve(results[name] ?? { data: [], error: null }).then(res),
    };
    for (const op of ["select", "insert", "delete", "eq", "order", "limit"]) {
      q[op] = (...args: unknown[]) => {
        ops.push([name, op, args]);
        return q;
      };
    }
    return q;
  };
  const rpc = (name: string, args: unknown) => {
    ops.push([name, "rpc", [args]]);
    return query(name);
  };
  return { client: { from: query, rpc } as unknown as SupabaseClient, ops };
}

describe("searchCompanies", () => {
  it("前後の空白を除いて探し、会社の形にそろえる", async () => {
    const { client, ops } = fake({
      search_companies: { data: [{ code: "73710", name: "Ｚｅｎｋｅｎ", market: "グロース" }], error: null },
    });
    expect(await searchCompanies(client, " 7371 ")).toEqual([{ code: "73710", name: "Ｚｅｎｋｅｎ", market: "グロース" }]);
    expect(ops[0]).toEqual(["search_companies", "rpc", [{ q: "7371" }]]);
  });
  it("空白だけなら DB に聞かない。読めなければ例外", async () => {
    const empty = fake({});
    expect(await searchCompanies(empty.client, "　 ")).toEqual([]);
    expect(empty.ops).toEqual([]);
    const ng = fake({ search_companies: { data: null, error: { message: "x" } } });
    await expect(searchCompanies(ng.client, "a")).rejects.toThrow("会社を探せませんでした");
  });
});

describe("addCompany と removeCompany", () => {
  it("もう足してある会社は成功にし、ほかのエラーは文を返す", async () => {
    expect(await addCompany(fake({ manual_candidates: { error: null } }).client, "73710")).toEqual({ ok: true });
    expect(await addCompany(fake({ manual_candidates: { error: { code: "23505" } } }).client, "73710")).toEqual({ ok: true });
    expect(await addCompany(fake({ manual_candidates: { error: { code: "23503" } } }).client, "0")).toMatchObject({ ok: false });
  });
  it("外すときは、そのコードの行だけを消す", async () => {
    const { client, ops } = fake({ manual_candidates: { error: null } });
    expect(await removeCompany(client, "73710")).toEqual({ ok: true });
    expect(ops).toContainEqual(["manual_candidates", "eq", ["code", "73710"]]);
  });
});

describe("loadManualCompanies", () => {
  const manual = { data: [{ code: "73710", stocks: { name: "Zenken", market: "グロース" } }], error: null };
  it("最新の指標と最後の分析（日本時間の日付）をつける", async () => {
    const { client } = fake({
      manual_candidates: manual,
      metrics_daily: { data: [{ market_cap: "5000000000", temperature: "普通" }], error: null },
      analysis_reports: { data: [{ verdict: "avoid", created_at: "2026-12-29T16:00:00Z" }], error: null },
    });
    expect(await loadManualCompanies(client)).toEqual([
      {
        code: "73710",
        name: "Zenken",
        market: "グロース",
        marketCap: 5e9,
        temperature: "普通",
        lastReport: { date: "2026-12-30", verdict: expect.any(String) },
      },
    ]);
  });
  it("指標も分析も無ければ null にする", async () => {
    const [row] = await loadManualCompanies(fake({ manual_candidates: manual }).client);
    expect(row).toMatchObject({ marketCap: null, temperature: null, lastReport: null });
  });
});
