import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadHypothesisOptions, loadReports, saveReport } from "./store";

function fake(result: { data?: unknown; error: unknown }) {
  const calls: [string, unknown[]][] = [];
  const q: Record<string, unknown> = {
    then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
  };
  for (const op of ["from", "select", "order", "insert", "eq"]) {
    q[op] = (...args: unknown[]) => (calls.push([op, args]), q);
  }
  return { client: q as unknown as SupabaseClient, calls };
}

const raw = {
  id: "r1",
  framework: "endo",
  verdict: "avoid",
  body: "b",
  hypothesis_id: "h1",
  created_at: "2026-12-17T00:00:00Z",
};

describe("loadReports", () => {
  it("その銘柄のレポートを新しい順に読み、参照元の文字列以外は捨てる", async () => {
    const { client, calls } = fake({
      data: [
        { ...raw, sources: ["https://e.example", 1] },
        { ...raw, id: "r2", sources: null },
      ],
      error: null,
    });
    const rows = await loadReports(client, "13010");
    expect(calls.slice(0, 1)).toEqual([["from", ["analysis_reports"]]]);
    expect(calls).toContainEqual(["eq", ["code", "13010"]]);
    expect(calls).toContainEqual(["order", ["created_at", { ascending: false }]]);
    const row = { framework: "endo", verdict: "avoid", body: "b", hypothesisId: "h1" };
    expect(rows).toEqual([
      { ...row, id: "r1", sources: ["https://e.example"], createdAt: raw.created_at },
      { ...row, id: "r2", sources: [], createdAt: raw.created_at },
    ]);
  });
  it("読めなければ例外", async () => {
    const { client } = fake({ data: null, error: { message: "x" } });
    await expect(loadReports(client, "13010")).rejects.toThrow("AI 分析レポートを読めませんでした");
  });
});

describe("loadHypothesisOptions", () => {
  it("その銘柄の仮説を読む", async () => {
    const { client, calls } = fake({
      data: [{ id: "h1", body: "b", status: "open" }],
      error: null,
    });
    const rows = await loadHypothesisOptions(client, "13010");
    expect(rows).toEqual([{ id: "h1", body: "b", status: "open" }]);
    expect(calls).toContainEqual(["from", ["hypotheses"]]);
    expect(calls).toContainEqual(["eq", ["code", "13010"]]);
  });
});

describe("saveReport", () => {
  const input = { code: "13010", framework: "kiyohara", verdict: "buy_now", hypothesisId: "" };
  it("検証を通れば参照元つきで insert する", async () => {
    const { client, calls } = fake({ data: [{ id: "r1" }], error: null });
    const r = await saveReport(client, { ...input, body: "根拠 https://e.example/x" });
    expect(r).toEqual({ ok: true, id: "r1" });
    expect(calls).toContainEqual([
      "insert",
      [
        {
          code: "13010",
          framework: "kiyohara",
          verdict: "buy_now",
          body: "根拠 https://e.example/x",
          hypothesis_id: null,
          sources: ["https://e.example/x"],
        },
      ],
    ]);
  });
  it("検証で落ちたら DB に書かない", async () => {
    const { client, calls } = fake({ error: null });
    expect((await saveReport(client, { ...input, verdict: "", body: "x" })).ok).toBe(false);
    expect(calls).toEqual([]);
  });
  it("DB のエラーは決まった文言で返す", async () => {
    const { client } = fake({ error: { message: "boom" } });
    const r = await saveReport(client, { ...input, body: "x" });
    expect(r).toEqual({
      ok: false,
      error: "保存できませんでした。時間をおいてもう一度試してください",
    });
  });
});
