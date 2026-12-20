import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { buildTobViews, loadTobDocs } from "./tob";

function fakeSupabase(result: { data: unknown; error: unknown }) {
  const ops: [string, unknown[]][] = [];
  const q: Record<string, unknown> = {
    then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
  };
  for (const op of ["select", "eq", "in", "order", "limit"]) {
    q[op] = (...args: unknown[]) => {
      ops.push([op, args]);
      return q;
    };
  }
  return { client: { from: () => q } as unknown as SupabaseClient, ops };
}

const doc = (i: number, over: Record<string, unknown> = {}) => ({
  doc_id: `S${i}`,
  doc_type_code: "240",
  filer_name: `提出者${i}`,
  doc_description: `説明${i}`,
  submitted_at: `2026-12-${String(i).padStart(2, "0")}T00:00:00Z`,
  withdrawal_status: "0",
  ...over,
});

describe("buildTobViews", () => {
  it("240 と 290 の行が提出日の新しい順に表示される", () => {
    const v = buildTobViews([doc(1, { doc_type_code: "240" }), doc(2, { doc_type_code: "290" })]);
    expect(v.map((r) => r.docId)).toEqual(["S2", "S1"]);
    expect(v.map((r) => r.docTypeLabel)).toEqual(["意見表明報告書", "公開買付届出書"]);
  });

  it("120 や 350 の行はこの節に表示されない", () => {
    const v = buildTobViews([doc(1, { doc_type_code: "120" }), doc(2, { doc_type_code: "350" })]);
    expect(v).toEqual([]);
  });

  it("12 件あるとき新しい 10 件だけが表示される", () => {
    const v = buildTobViews(Array.from({ length: 12 }, (_, i) => doc(i + 1)));
    expect(v).toHaveLength(10);
    expect(v[0].docId).toBe("S12");
    expect(v[9].docId).toBe("S3");
  });

  it("submitted_at が 2026-12-17T16:30:00Z の行の提出日は「2026-12-18」（日本時間）", () => {
    const v = buildTobViews([doc(1, { submitted_at: "2026-12-17T16:30:00Z" })]);
    expect(v[0].submittedDate).toBe("2026-12-18");
  });

  it("260 は「公開買付撤回届出書」と表示される", () => {
    const v = buildTobViews([doc(1, { doc_type_code: "260" })]);
    expect(v[0].docTypeLabel).toBe("公開買付撤回届出書");
  });

  it("withdrawal_status が 1 の行は withdrawn が true で、EDINET へのリンクが付く", () => {
    const v = buildTobViews([doc(1, { withdrawal_status: "1" }), doc(2)]);
    expect(v.find((r) => r.docId === "S1")?.withdrawn).toBe(true);
    expect(v.find((r) => r.docId === "S2")?.withdrawn).toBe(false);
    expect(v[0].url).toBe("https://disclosure2.edinet-fsa.go.jp/WZEK0040.aspx?S1=S2");
  });

  it("filer_name が null の行は提出者が「-」でエラーにならない", () => {
    const v = buildTobViews([doc(1, { filer_name: null, doc_description: null })]);
    expect(v[0].filerName).toBe("-");
    expect(v[0].description).toBe("-");
  });
});

describe("loadTobDocs", () => {
  it("code と種別で絞り、submitted_at の降順と limit 10 を頼む", async () => {
    const { client, ops } = fakeSupabase({ data: [], error: null });
    await loadTobDocs(client, "13010");
    expect(ops).toContainEqual(["eq", ["code", "13010"]]);
    expect(ops).toContainEqual(["in", ["doc_type_code", ["240", "250", "260", "270", "290"]]]);
    expect(ops).toContainEqual(["order", ["submitted_at", { ascending: false }]]);
    expect(ops).toContainEqual(["limit", [10]]);
  });

  it("行が無いときや失敗したときは空（画面は「公開買付の書類はありません」）", async () => {
    const { client } = fakeSupabase({ data: [], error: null });
    expect(await loadTobDocs(client, "9999")).toEqual([]);
    const e = fakeSupabase({ data: null, error: { message: "x" } });
    expect(await loadTobDocs(e.client, "9999")).toEqual([]);
  });
});
