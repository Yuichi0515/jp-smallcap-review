import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { DEFAULT_MERGED_PARAMS, type MergedParams } from "@/lib/screening/merged";
import { loadMergedVersions, validateMergedForm } from "./merged";
import { activateVersion, saveVersion } from "./store";

const BASE = DEFAULT_MERGED_PARAMS;
const ID = "11111111-1111-4111-8111-111111111111";

/** 条件セットから、フォームの全項目を文字列で作る。 */
function formOf(p: MergedParams): Record<string, string | string[]> {
  const f: Record<string, string | string[]> = {
    top_n: String(p.merged.top_n),
    "universe.markets": p.universe.markets,
  };
  for (const [k, v] of Object.entries(p.universe)) if (typeof v === "number") f[`universe.${k}`] = String(v);
  for (const [n, c] of Object.entries(p.merged.conditions)) {
    f[`conditions.${n}.mode`] = c.mode;
    f[`conditions.${n}.penalty`] = String(c.penalty);
    if (c.min !== undefined) f[`conditions.${n}.min`] = String(c.min);
  }
  for (const [n, c] of Object.entries(p.merged.future)) {
    for (const [k, v] of Object.entries(c)) f[`future.${n}.${k}`] = String(v);
  }
  for (const [n, w] of Object.entries(p.merged.weights)) f[`weights.${n}`] = String(w);
  return f;
}

describe("validateMergedForm", () => {
  it("初期値のフォームは初期値の条件セットになる", () => {
    expect(validateMergedForm(formOf(BASE), BASE)).toEqual({ ok: true, params: BASE });
  });

  it("7 つの条件のどれも mode を penalty / required / off に変えられる", () => {
    const names = Object.keys(BASE.merged.conditions);
    expect(names).toHaveLength(7);
    for (const name of names) {
      for (const mode of ["penalty", "required", "off"]) {
        const r = validateMergedForm({ ...formOf(BASE), [`conditions.${name}.mode`]: mode }, BASE);
        expect(r.ok && r.params.merged.conditions[name].mode).toBe(mode);
      }
    }
  });

  it("mode がそれ以外の値ならエラーになる", () => {
    const r = validateMergedForm({ ...formOf(BASE), "conditions.per.mode": "must" }, BASE);
    expect(r).toMatchObject({ ok: false, errors: { "conditions.per.mode": expect.any(String) } });
  });

  it("しきい値、減点、配点、重み、候補数、ユニバースの値をすべて変えられる", () => {
    const r = validateMergedForm(
      {
        ...formOf(BASE),
        "universe.min_close": "200",
        "conditions.growth_rate.min": "0.2",
        "conditions.growth_rate.penalty": "5",
        "future.listed_years.points": "30",
        "future.listed_years.max": "3",
        "weights.future_score": "0.5",
        top_n: "7",
      },
      BASE,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.params.universe.min_close).toBe(200);
    expect(r.params.merged.conditions.growth_rate).toEqual({ mode: "penalty", min: 0.2, penalty: 5 });
    expect(r.params.merged.future.listed_years).toEqual({ points: 30, max: 3 });
    expect(r.params.merged.weights.future_score).toBe(0.5);
    expect(r.params.merged.top_n).toBe(7);
  });

  it("減点と配点は 0 以上 100 以下、重みは 0 以上でなければならない", () => {
    const r = validateMergedForm(
      {
        ...formOf(BASE),
        "conditions.per.penalty": "101",
        "future.founder_active.points": "-1",
        "weights.growth_rate": "-0.1",
      },
      BASE,
    );
    expect(r).toMatchObject({
      ok: false,
      errors: {
        "conditions.per.penalty": expect.any(String),
        "future.founder_active.points": expect.any(String),
        "weights.growth_rate": expect.any(String),
      },
    });
  });

  it("重みの合計が 0 のときはエラーになる", () => {
    const f = formOf(BASE);
    for (const n of Object.keys(BASE.merged.weights)) f[`weights.${n}`] = "0";
    expect(validateMergedForm(f, BASE)).toMatchObject({ ok: false, errors: { weights: expect.any(String) } });
  });

  it("時価総額の上限が 300 億円を超えると「300 億円以下で入力してください」になる", () => {
    const over = validateMergedForm({ ...formOf(BASE), "universe.max_market_cap": "30000000001" }, BASE);
    expect(over).toMatchObject({
      ok: false,
      errors: { "universe.max_market_cap": "300 億円以下で入力してください" },
    });
    expect(validateMergedForm({ ...formOf(BASE), "universe.max_market_cap": "30000000000" }, BASE).ok).toBe(true);
  });

  it("空欄、数値でない値、範囲外は、項目のキーごとに日本語のエラーを返す", () => {
    const r = validateMergedForm(
      { ...formOf(BASE), top_n: "", "universe.min_close": "abc", "conditions.growth_rate.min": "1000" },
      BASE,
    );
    expect(r).toEqual({
      ok: false,
      errors: {
        top_n: "入力してください",
        "universe.min_close": "数値で入力してください",
        "conditions.growth_rate.min": "-10 以上 100 以下で入力してください",
      },
    });
  });
});

type Result = { data?: unknown; error?: { message: string } | null };

/** どの呼び出しにも同じ結果を返す偽の Supabase。呼ばれた操作を記録する。 */
function fake(result: Result) {
  const ops: [string, unknown[]][] = [];
  const q: Record<string, unknown> = {
    then: (res: (v: unknown) => unknown) =>
      Promise.resolve({ data: null, error: null, ...result }).then(res),
  };
  for (const op of ["select", "eq", "order", "insert", "update", "neq", "in", "limit"]) {
    q[op] = (...a: unknown[]) => {
      ops.push([op, a]);
      return q;
    };
  }
  return { client: { from: () => q } as unknown as SupabaseClient, ops };
}

describe("loadMergedVersions", () => {
  it("strategy = 'merged' の版を新しい順に返し、params を初期値で補う", async () => {
    const { client, ops } = fake({
      data: [
        { id: "a", version: 2, params: { merged: { top_n: 3 } }, is_active: true, note: "メモ", created_at: "2026-01-02" },
        { id: "b", version: 1, params: null, is_active: false, note: null, created_at: "2026-01-01" },
      ],
    });
    const r = await loadMergedVersions(client);
    expect(ops).toContainEqual(["eq", ["strategy", "merged"]]);
    expect(ops).toContainEqual(["order", ["version", { ascending: false }]]);
    expect(r[0].params.merged.top_n).toBe(3);
    expect(r[0].params.merged.weights).toEqual(BASE.merged.weights);
    expect(r[0].isActive).toBe(true);
    expect(r[1].params).toEqual(BASE);
  });

  it("読み込みに失敗したら例外を投げる", async () => {
    const { client } = fake({ error: { message: "boom" } });
    await expect(loadMergedVersions(client)).rejects.toThrow("boom");
  });
});

describe("store の merged 対応", () => {
  it("saveVersion は merged の条件を保存できる", async () => {
    const { client, ops } = fake({ data: [{ version: 1 }] });
    expect(await saveVersion(client, "merged", BASE, "")).toEqual({ ok: true, version: 2 });
    expect(ops).toContainEqual(["eq", ["strategy", "merged"]]);
  });

  it("activateVersion は merged の版を有効にできる", async () => {
    const { client } = fake({ data: [{ id: ID }] });
    expect(await activateVersion(client, "merged", ID)).toEqual({ ok: true });
  });
});
