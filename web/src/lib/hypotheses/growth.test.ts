import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { isBothNo, loadGrowthCheck, saveGrowthCheck, validateGrowthCheck } from "./growth";

const ID = "11111111-2222-3333-4444-555555555555";

function fakeSupabase(result: { data?: unknown; error?: unknown }, throws = false) {
  const ops: [string, unknown[]][] = [];
  const client = {
    from(table: string) {
      if (throws) throw new Error("boom");
      ops.push(["from", [table]]);
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) =>
          Promise.resolve({ data: null, error: null, ...result }).then(res),
      };
      for (const op of ["select", "eq", "limit", "upsert"]) {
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

describe("validateGrowthCheck（検証）", () => {
  it("はい・いいえ・不明とメモを受け付ける", () => {
    const r = validateGrowthCheck({ graduates: "yes", product: "no", note: " 良い " });
    expect(r).toEqual({ ok: true, value: { graduates: "yes", product: "no", note: "良い" } });
  });

  it("3 つの値以外は日本語のエラー", () => {
    const r = validateGrowthCheck({ graduates: "maybe", product: "yes" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("高学歴");
    const r2 = validateGrowthCheck({ graduates: "yes", product: null });
    expect(r2.ok).toBe(false);
  });

  it("メモは 500 文字まで。501 文字は日本語のエラー", () => {
    const ok = validateGrowthCheck({ graduates: "yes", product: "yes", note: "あ".repeat(500) });
    expect(ok.ok).toBe(true);
    const ng = validateGrowthCheck({ graduates: "yes", product: "yes", note: "あ".repeat(501) });
    expect(ng).toEqual({ ok: false, error: "メモは 500 文字までです" });
  });
});

describe("isBothNo", () => {
  it("両方「いいえ」のときだけ true", () => {
    expect(isBothNo({ graduates: "no", product: "no", note: "" })).toBe(true);
    expect(isBothNo({ graduates: "no", product: "unknown", note: "" })).toBe(false);
    expect(isBothNo({ graduates: "yes", product: "no", note: "" })).toBe(false);
  });
});

describe("loadGrowthCheck（読み込み）", () => {
  it("行が無ければ両方「不明」", async () => {
    const { client } = fakeSupabase({ data: [] });
    expect(await loadGrowthCheck(client, ID)).toEqual({
      ok: true,
      check: { graduates: "unknown", product: "unknown", note: "" },
    });
  });

  it("保存済みの答えを返す", async () => {
    const { client, ops } = fakeSupabase({ data: [{ graduates: "no", product: "yes", note: "m" }] });
    expect(await loadGrowthCheck(client, ID)).toEqual({
      ok: true,
      check: { graduates: "no", product: "yes", note: "m" },
    });
    expect(ops).toContainEqual(["from", ["hypothesis_growth_checks"]]);
    expect(ops).toContainEqual(["eq", ["hypothesis_id", ID]]);
  });

  it("テーブルが無い（エラー）ときは ok: false で投げない", async () => {
    const { client } = fakeSupabase({ error: { message: "relation does not exist" } });
    expect(await loadGrowthCheck(client, ID)).toEqual({ ok: false, error: "読み込めませんでした" });
  });

  it("例外が起きても ok: false", async () => {
    const { client } = fakeSupabase({}, true);
    expect(await loadGrowthCheck(client, ID)).toEqual({ ok: false, error: "読み込めませんでした" });
  });
});

describe("saveGrowthCheck（保存）", () => {
  it("upsert し、updated_at も入れる。空のメモは null", async () => {
    const { client, ops } = fakeSupabase({});
    const now = new Date("2026-12-25T00:00:00Z");
    const r = await saveGrowthCheck(client, ID, { graduates: "yes", product: "no", note: "" }, now);
    expect(r).toEqual({ ok: true });
    const up = ops.find(([op]) => op === "upsert");
    expect(up?.[1]).toEqual([
      {
        hypothesis_id: ID,
        graduates: "yes",
        product: "no",
        note: null,
        updated_at: "2026-12-25T00:00:00.000Z",
      },
      { onConflict: "hypothesis_id" },
    ]);
  });

  it("不正な値と長すぎるメモは保存せずエラー", async () => {
    const { client, ops } = fakeSupabase({});
    const a = await saveGrowthCheck(client, ID, { graduates: "x", product: "yes" });
    const b = await saveGrowthCheck(client, ID, {
      graduates: "yes",
      product: "yes",
      note: "あ".repeat(501),
    });
    expect(a.ok).toBe(false);
    expect(b).toEqual({ ok: false, error: "メモは 500 文字までです" });
    expect(ops.some(([op]) => op === "upsert")).toBe(false);
  });

  it("id が不正なら保存しない", async () => {
    const { client, ops } = fakeSupabase({});
    const r = await saveGrowthCheck(client, "abc", { graduates: "yes", product: "yes" });
    expect(r).toEqual({ ok: false, error: "仮説が見つかりません" });
    expect(ops).toEqual([]);
  });

  it("DB のエラーは日本語で返す", async () => {
    const { client } = fakeSupabase({ error: { message: "rls" } });
    const r = await saveGrowthCheck(client, ID, { graduates: "yes", product: "yes" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("保存できませんでした");
  });
});
