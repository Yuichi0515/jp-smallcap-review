import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadReviews, saveAiResult, saveReview } from "./store";

function fake(result: { data?: unknown; error: unknown }) {
  const calls: [string, unknown[]][] = [];
  const client = {
    from(table: string) {
      calls.push(["from", [table]]);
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

describe("loadReviews", () => {
  it("reviews を新しい順に読んで整える", async () => {
    const { client, calls } = fake({
      data: [
        { id: "r1", period_start: "2026-12-07", period_end: "2026-12-13", body: "b", ai_result: null },
      ],
      error: null,
    });
    const rows = await loadReviews(client);
    expect(calls).toContainEqual(["order", ["period_start", { ascending: false }]]);
    expect(rows).toEqual([
      { id: "r1", periodStart: "2026-12-07", periodEnd: "2026-12-13", body: "b", aiResult: null },
    ]);
  });
  it("読めなければ例外", async () => {
    const { client } = fake({ data: null, error: { message: "x" } });
    await expect(loadReviews(client)).rejects.toThrow("振り返りを読めませんでした");
  });
});

describe("saveReview", () => {
  it("検証を通れば reviews に insert する", async () => {
    const { client, calls } = fake({ error: null });
    const r = await saveReview(client, {
      periodStart: "2026-12-07",
      periodEnd: "2026-12-13",
      body: "本文",
    });
    expect(r).toEqual({ ok: true });
    expect(calls).toContainEqual([
      "insert",
      [{ period_start: "2026-12-07", period_end: "2026-12-13", body: "本文" }],
    ]);
  });
  it("開始が終了より後なら保存しない", async () => {
    const { client, calls } = fake({ error: null });
    const r = await saveReview(client, {
      periodStart: "2026-12-14",
      periodEnd: "2026-12-13",
      body: "本文",
    });
    expect(r.ok).toBe(false);
    expect(calls).toEqual([]);
  });
  it("DB のエラーは汎用の文言にする", async () => {
    const { client } = fake({ error: { message: "secret" } });
    const r = await saveReview(client, { periodStart: "2026-12-07", periodEnd: "2026-12-07", body: "b" });
    expect(r).toEqual({ ok: false, error: expect.not.stringContaining("secret") });
  });
});

describe("saveAiResult", () => {
  it("ai_result を更新する", async () => {
    const { client, calls } = fake({ data: [{ id: "r1" }], error: null });
    expect(await saveAiResult(client, "r1", "結果")).toEqual({ ok: true });
    expect(calls).toContainEqual(["update", [{ ai_result: "結果" }]]);
    expect(calls).toContainEqual(["eq", ["id", "r1"]]);
  });
  it("対象が無い、空のときはエラー", async () => {
    const none = fake({ data: [], error: null });
    expect((await saveAiResult(none.client, "r1", "結果")).ok).toBe(false);
    const empty = fake({ data: [{ id: "r1" }], error: null });
    expect((await saveAiResult(empty.client, "r1", " ")).ok).toBe(false);
  });
});
