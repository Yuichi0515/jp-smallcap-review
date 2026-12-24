import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { defaultPeriods, requestBacktest, validatePeriods } from "./request";

const TODAY = "2026-12-22";
const OK = {
  conditionId: "c1",
  trainFrom: "2026-01-01",
  trainTo: "2026-06-30",
  testFrom: "2026-07-01",
  testTo: "2026-12-21",
};

type Opts = {
  cond?: { data: unknown; error: unknown };
  running?: { data: unknown; error: unknown };
  insert?: { data: unknown; error: unknown };
};

function fakeSupabase(o: Opts = {}) {
  const inserted: unknown[] = [];
  const cond = o.cond ?? { data: { id: "c1", strategy: "endo", params: { a: 1 } }, error: null };
  const running = o.running ?? { data: [], error: null };
  const insert = o.insert ?? { data: { id: "b1" }, error: null };
  const client = {
    from(table: string) {
      const result = table === "screening_conditions" ? cond : running;
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "eq", "in", "limit"]) q[op] = () => q;
      q.maybeSingle = () => Promise.resolve(cond);
      q.insert = (row: unknown) => {
        inserted.push(row);
        return { select: () => ({ single: () => Promise.resolve(insert) }) };
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, inserted };
}

describe("validatePeriods", () => {
  it("正しい期間なら null", () => {
    expect(validatePeriods(OK, TODAY)).toBeNull();
  });
  it("日付は YYYY-MM-DD でなければ日本語のエラー", () => {
    expect(validatePeriods({ ...OK, trainFrom: "2026/01/01" }, TODAY)).toContain("YYYY-MM-DD");
    expect(validatePeriods({ ...OK, testTo: "2026-02-30" }, TODAY)).toContain("YYYY-MM-DD");
  });
  it("train_from <= train_to < test_from <= test_to でなければエラー", () => {
    expect(validatePeriods({ ...OK, trainFrom: "2026-07-01" }, TODAY)).not.toBeNull();
    expect(validatePeriods({ ...OK, testFrom: "2026-06-30" }, TODAY)).not.toBeNull();
    expect(validatePeriods({ ...OK, testTo: "2026-06-30" }, TODAY)).not.toBeNull();
    expect(validatePeriods({ ...OK, trainTo: "2026-01-01", testFrom: "2026-01-02" }, TODAY)).toBeNull();
  });
  it("終わりの日は今日より前だけ", () => {
    expect(validatePeriods({ ...OK, testTo: TODAY }, TODAY)).toContain("今日より前");
    expect(validatePeriods({ ...OK, testTo: "2026-12-23" }, TODAY)).toContain("今日より前");
  });
});

describe("requestBacktest", () => {
  it("条件の strategy と params を写して requested で insert する", async () => {
    const { client, inserted } = fakeSupabase();
    const r = await requestBacktest(client, OK, TODAY);
    expect(r).toEqual({ ok: true, id: "b1" });
    expect(inserted).toEqual([
      {
        strategy: "endo",
        condition_id: "c1",
        params: { a: 1 },
        train_from: "2026-01-01",
        train_to: "2026-06-30",
        test_from: "2026-07-01",
        test_to: "2026-12-21",
        status: "requested",
      },
    ]);
  });
  it("同じ版で requested か running があれば「実行中の過去検証があります」", async () => {
    const { client, inserted } = fakeSupabase({ running: { data: [{ id: "x" }], error: null } });
    const r = await requestBacktest(client, OK, TODAY);
    expect(r).toEqual({ ok: false, error: "実行中の過去検証があります" });
    expect(inserted).toEqual([]);
  });
  it("条件が無ければエラー", async () => {
    const { client } = fakeSupabase({ cond: { data: null, error: null } });
    expect(await requestBacktest(client, OK, TODAY)).toEqual({
      ok: false,
      error: "条件が見つかりません",
    });
  });
});

describe("defaultPeriods", () => {
  it("暦日で半分に分ける（偶数日）", () => {
    expect(defaultPeriods("2026-01-01", "2026-01-10", "2026-02-01")).toEqual({
      trainFrom: "2026-01-01",
      trainTo: "2026-01-05",
      testFrom: "2026-01-06",
      testTo: "2026-01-10",
    });
  });
  it("奇数日なら前半を 1 日多くする", () => {
    const p = defaultPeriods("2026-01-01", "2026-01-11", "2026-02-01")!;
    expect([p.trainTo, p.testFrom]).toEqual(["2026-01-06", "2026-01-07"]);
  });
  it("指標の最新の日が今日なら、確認用の終了日は今日の前日にする", () => {
    const p = defaultPeriods("2026-09-16", "2026-12-24", "2026-12-24")!;
    expect(p.testTo).toBe("2026-12-23");
  });
  it("指標の最新の日が今日より前なら、そのまま使う", () => {
    const p = defaultPeriods("2026-09-16", "2026-12-22", "2026-12-24")!;
    expect(p.testTo).toBe("2026-12-22");
  });
  it("終了日が開始日より前になるときは null を返す", () => {
    expect(defaultPeriods("2026-12-24", "2026-12-24", "2026-12-24")).toBeNull();
    expect(defaultPeriods("2026-12-25", "2026-12-25", "2026-12-24")).toBeNull();
  });
  it("初期値は検証を通る", () => {
    const p = defaultPeriods("2026-09-16", "2026-12-24", "2026-12-24")!;
    expect(validatePeriods(p, "2026-12-24")).toBeNull();
  });
});
