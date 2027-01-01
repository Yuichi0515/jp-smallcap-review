import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadHypothesis, parseStatus, updateHypothesisStatus } from "./detail";

const ID = "11111111-2222-3333-4444-555555555555";

function fakeSupabase(result: { data: unknown; error: unknown }) {
  const ops: [string, unknown[]][] = [];
  const client = {
    from(table: string) {
      ops.push(["from", [table]]);
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "update", "eq", "limit"]) {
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

describe("parseStatus", () => {
  it("4 つの状態だけを受け付ける", () => {
    expect(parseStatus("confirmed")).toBe("confirmed");
    expect(parseStatus("done")).toBeNull();
    expect(parseStatus(null)).toBeNull();
  });
});

describe("updateHypothesisStatus", () => {
  it("状態（open/confirmed/rejected/closed）を詳細から更新できる", async () => {
    const { client, ops } = fakeSupabase({ data: [{ id: ID }], error: null });
    expect(await updateHypothesisStatus(client, ID, "rejected")).toEqual({ ok: true });
    expect(ops).toContainEqual(["from", ["hypotheses"]]);
    expect(ops).toContainEqual(["update", [{ status: "rejected" }]]);
    expect(ops).toContainEqual(["eq", ["id", ID]]);
  });
  it("正しくない状態は DB に触れずエラーにする", async () => {
    const { client, ops } = fakeSupabase({ data: [{ id: ID }], error: null });
    expect((await updateHypothesisStatus(client, ID, "bogus")).ok).toBe(false);
    expect(ops).toEqual([]);
  });
  it("id が uuid でないときは DB に触れずエラーにする", async () => {
    const { client, ops } = fakeSupabase({ data: [], error: null });
    expect((await updateHypothesisStatus(client, "abc", "open")).ok).toBe(false);
    expect(ops).toEqual([]);
  });
  it("更新された行が 0 件（他のユーザーの仮説・存在しない id）ならエラー", async () => {
    const { client } = fakeSupabase({ data: [], error: null });
    expect(await updateHypothesisStatus(client, ID, "open")).toEqual({
      ok: false,
      error: "仮説が見つかりません",
    });
  });
  it("DB のエラーは内部の詳細を出さずエラーにする", async () => {
    const { client } = fakeSupabase({ data: null, error: { message: "secret" } });
    const r = await updateHypothesisStatus(client, ID, "open");
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("secret");
  });
});

describe("loadHypothesis", () => {
  it("本文・銘柄・状態・作成日を返す", async () => {
    const { client } = fakeSupabase({
      data: [
        {
          id: ID,
          code: "1111",
          body: "本文",
          status: "open",
          catalyst: "上方修正",
          judge_on: "2027-02-26",
          win_checks: [{ metric: "price", op: ">=", value: 1300 }],
          lose_checks: [],
          created_at: "2026-12-10T03:00:00+00:00",
          stocks: [{ name: "A社" }],
        },
      ],
      error: null,
    });
    expect(await loadHypothesis(client, ID)).toEqual({
      id: ID,
      code: "1111",
      name: "A社",
      body: "本文",
      status: "open",
      createdDate: "2026-12-10",
      conditions: {
        catalyst: "上方修正",
        judge_on: "2027-02-26",
        win_condition: null,
        lose_condition: null,
        biggest_worry: null,
        win_checks: [{ metric: "price", op: ">=", value: 1300 }],
        lose_checks: [],
      },
    });
  });
  it("他のユーザーの仮説や存在しない id、uuid でない id は null（404）", async () => {
    const { client } = fakeSupabase({ data: [], error: null });
    expect(await loadHypothesis(client, ID)).toBeNull();
    const { client: c2, ops } = fakeSupabase({ data: [], error: null });
    expect(await loadHypothesis(c2, "x")).toBeNull();
    expect(ops).toEqual([]);
  });
  it("読み込みエラーは例外にする", async () => {
    const { client } = fakeSupabase({ data: null, error: { message: "boom" } });
    await expect(loadHypothesis(client, ID)).rejects.toThrow();
  });
});
