import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { decideProposal, loadProposals, saveProposal } from "./store";

/** 呼ばれるたびに results の先頭から順に結果を返す偽クライアント。 */
function fake(...results: { data?: unknown; error: unknown }[]) {
  const calls: [string, unknown[]][] = [];
  let i = 0;
  const client = {
    from(table: string) {
      calls.push(["from", [table]]);
      const result = results[Math.min(i++, results.length - 1)];
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "order", "insert", "update", "eq"]) {
        q[op] = (...args: unknown[]) => {
          calls.push([op, args]);
          return q;
        };
      }
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe("loadProposals", () => {
  it("月の新しい順、同じ月は作った新しい順に読んで整える", async () => {
    const { client, calls } = fake({
      data: [
        {
          id: "p1",
          period_month: "2026-12",
          target: "screening",
          body: "b",
          status: "adopted",
          decision_note: "n",
        },
      ],
      error: null,
    });
    const rows = await loadProposals(client);
    const orders = calls.filter((c) => c[0] === "order");
    expect(orders[0]).toEqual(["order", ["period_month", { ascending: false, nullsFirst: false }]]);
    expect(orders[1]).toEqual(["order", ["created_at", { ascending: false }]]);
    expect(rows).toEqual([
      { id: "p1", periodMonth: "2026-12", target: "screening", body: "b", status: "adopted", decisionNote: "n" },
    ]);
  });
  it("読めなければ例外", async () => {
    const { client } = fake({ data: null, error: { message: "x" } });
    await expect(loadProposals(client)).rejects.toThrow("改善提案を読めませんでした");
  });
});

describe("saveProposal", () => {
  it("検証を通れば状態 proposed で insert する", async () => {
    const { client, calls } = fake({ error: null });
    const r = await saveProposal(client, { periodMonth: "2026-12", target: "screening", body: "案" });
    expect(r).toEqual({ ok: true });
    expect(calls).toContainEqual([
      "insert",
      [{ period_month: "2026-12", target: "screening", body: "案", status: "proposed" }],
    ]);
  });
  it("検証に通らなければ保存せず日本語のエラー", async () => {
    const { client, calls } = fake({ error: null });
    const r = await saveProposal(client, { periodMonth: "2026-13", target: "screening", body: "案" });
    expect(r.ok).toBe(false);
    expect(calls.some((c) => c[0] === "insert")).toBe(false);
  });
  it("DB のエラーは日本語で返す", async () => {
    const { client } = fake({ error: { message: "boom" } });
    const r = await saveProposal(client, { periodMonth: "2026-12", target: "analysis", body: "案" });
    expect(r).toEqual({ ok: false, error: expect.stringContaining("保存できませんでした") });
  });
});

describe("decideProposal", () => {
  it("検討中の提案に状態・理由・決めた日時を保存する", async () => {
    const { client, calls } = fake({ data: [{ id: "p1" }], error: null });
    const r = await decideProposal(client, { id: "p1", decision: "adopted", note: "理由" });
    expect(r).toEqual({ ok: true });
    const upd = calls.find((c) => c[0] === "update")?.[1][0] as Record<string, string>;
    expect(upd.status).toBe("adopted");
    expect(upd.decision_note).toBe("理由");
    expect(typeof upd.decided_at).toBe("string");
    expect(calls).toContainEqual(["eq", ["status", "proposed"]]);
  });
  it("すでに決めた提案は保存せず「すでに決めた提案です」を返す", async () => {
    const { client } = fake({ data: [], error: null }, { data: [{ status: "adopted" }], error: null });
    const r = await decideProposal(client, { id: "p1", decision: "rejected", note: "理由" });
    expect(r).toEqual({ ok: false, error: "すでに決めた提案です" });
  });
  it("提案が無ければ見つからないエラー", async () => {
    const { client } = fake({ data: [], error: null }, { data: [], error: null });
    const r = await decideProposal(client, { id: "p1", decision: "rejected", note: "理由" });
    expect(r).toEqual({ ok: false, error: "提案が見つかりません" });
  });
  it("理由が空なら保存しない", async () => {
    const { client, calls } = fake({ data: [{ id: "p1" }], error: null });
    const r = await decideProposal(client, { id: "p1", decision: "adopted", note: "" });
    expect(r.ok).toBe(false);
    expect(calls.some((c) => c[0] === "update")).toBe(false);
  });
});
