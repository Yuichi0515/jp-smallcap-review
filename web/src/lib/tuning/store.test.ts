import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS } from "@/lib/screening/rules";
import { activateVersion, saveVersion } from "./store";

type Result = { data?: unknown; error?: { message: string } | null };
type Op = [string, unknown[]];

/** from("screening_conditions") ごとに順番に結果を返す偽の Supabase。 */
function fake(results: Result[]) {
  const calls: Op[][] = [];
  const client = {
    from(table: string) {
      expect(table).toBe("screening_conditions");
      const ops: Op[] = [];
      calls.push(ops);
      const result = { data: null, error: null, ...results.shift()! };
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "insert", "update", "eq", "neq", "in", "order", "limit"]) {
        q[op] = (...args: unknown[]) => {
          ops.push([op, args]);
          return q;
        };
      }
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const ID = "11111111-1111-4111-8111-111111111111";
const PREV = "22222222-2222-4222-8222-222222222222";

describe("saveVersion", () => {
  it("保存は version を 1 つ上げ、is_active = false の新しい行を作る。メモを付けられる", async () => {
    const { client, calls } = fake([{ data: [{ version: 3 }] }, {}]);
    const r = await saveVersion(client, "endo", DEFAULT_PARAMS, "  過熱を外す  ");
    expect(r).toEqual({ ok: true, version: 4 });
    expect(calls[1]).toContainEqual([
      "insert",
      [{ strategy: "endo", version: 4, params: DEFAULT_PARAMS, is_active: false, note: "過熱を外す" }],
    ]);
  });

  it("版が無い戦略は version 1 から始め、空のメモは null にする", async () => {
    const { client, calls } = fake([{ data: [] }, {}]);
    const r = await saveVersion(client, "kiyohara", DEFAULT_PARAMS, "   ");
    expect(r).toEqual({ ok: true, version: 1 });
    expect(calls[1]).toContainEqual([
      "insert",
      [expect.objectContaining({ version: 1, note: null, is_active: false })],
    ]);
  });

  it("メモが長すぎるときは保存しない", async () => {
    const { client, calls } = fake([]);
    const r = await saveVersion(client, "endo", DEFAULT_PARAMS, "あ".repeat(201));
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("読み込みや挿入に失敗したら、内部のエラー文を出さずに失敗を返す", async () => {
    const a = await saveVersion(
      fake([{ error: { message: "secret" } }]).client,
      "endo",
      DEFAULT_PARAMS,
      "",
    );
    expect(a).toEqual({ ok: false, error: expect.not.stringContaining("secret") });
    const b = await saveVersion(
      fake([{ data: [] }, { error: { message: "secret" } }]).client,
      "endo",
      DEFAULT_PARAMS,
      "",
    );
    expect(b).toEqual({ ok: false, error: expect.not.stringContaining("secret") });
  });
});

describe("activateVersion", () => {
  it("有効にするときは、他の版を無効にしてから、選んだ版を有効にする", async () => {
    const { client, calls } = fake([{ data: [{ id: ID }] }, { data: [{ id: PREV }] }, {}, {}]);
    const r = await activateVersion(client, "endo", ID);
    expect(r).toEqual({ ok: true });
    expect(calls[2]).toContainEqual(["update", [{ is_active: false }]]);
    expect(calls[2]).toContainEqual(["neq", ["id", ID]]);
    expect(calls[2]).toContainEqual(["eq", ["strategy", "endo"]]);
    expect(calls[3]).toContainEqual(["update", [{ is_active: true }]]);
    expect(calls[3]).toContainEqual(["eq", ["id", ID]]);
  });

  it("前の版にも同じ操作で戻せる（無効の版を選べば、今の有効な版が外れる）", async () => {
    const { client, calls } = fake([{ data: [{ id: PREV }] }, { data: [{ id: ID }] }, {}, {}]);
    expect(await activateVersion(client, "kiyohara", PREV)).toEqual({ ok: true });
    expect(calls[2]).toContainEqual(["neq", ["id", PREV]]);
    expect(calls[3]).toContainEqual(["eq", ["id", PREV]]);
  });

  it("id が UUID でない、または見つからないときは何も更新しない", async () => {
    const a = fake([]);
    expect(await activateVersion(a.client, "endo", "x")).toEqual({
      ok: false,
      error: "版が見つかりません",
    });
    expect(a.calls).toHaveLength(0);
    const b = fake([{ data: [] }]);
    expect(await activateVersion(b.client, "endo", ID)).toEqual({
      ok: false,
      error: "版が見つかりません",
    });
    expect(b.calls).toHaveLength(1);
  });

  it("選んだ版の有効化に失敗したら、元の有効な版に戻す", async () => {
    const { client, calls } = fake([
      { data: [{ id: ID }] },
      { data: [{ id: PREV }] },
      {},
      { error: { message: "secret" } },
      {},
    ]);
    const r = await activateVersion(client, "endo", ID);
    expect(r).toEqual({ ok: false, error: expect.not.stringContaining("secret") });
    expect(calls[4]).toContainEqual(["update", [{ is_active: true }]]);
    expect(calls[4]).toContainEqual(["in", ["id", [PREV]]]);
  });
});
