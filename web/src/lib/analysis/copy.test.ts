import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  buildPromptsByFramework,
  initialFramework,
  loadActiveTemplates,
  loadCompanyPicks,
} from "./copy";
import type { PromptCompany } from "./prompt";

function fake(result: { data?: unknown; error: unknown } | Error) {
  const calls: [string, unknown[]][] = [];
  const q: Record<string, unknown> = {
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)).then(res, rej),
  };
  for (const op of ["from", "select", "order", "eq"]) {
    q[op] = (...args: unknown[]) => (calls.push([op, args]), q);
  }
  return { client: q as unknown as SupabaseClient, calls };
}

const company: PromptCompany = {
  code: "13010",
  name: "テスト",
  picks: [],
  metrics: null,
  edinet: null,
  mergedReasons: null,
  shareholders: null,
  largeHoldings: [],
  tobDocs: [],
  prices: [{ date: "2026-12-26", close: 1000 }],
  hypotheses: [],
};

describe("initialFramework", () => {
  it("視点の初期値は、最新の候補で順位がいちばん良い戦略", () => {
    expect(
      initialFramework([
        { strategy: "kiyohara", rank: 3, score: 90 },
        { strategy: "endo", rank: 1, score: 70 },
      ]),
    ).toBe("endo");
  });
  it("順位が同じなら、スコアが高い方", () => {
    expect(
      initialFramework([
        { strategy: "kiyohara", rank: 2, score: 70 },
        { strategy: "merged", rank: 2, score: 80 },
      ]),
    ).toBe("merged");
  });
  it("候補に無い会社は合流", () => {
    expect(initialFramework([])).toBe("merged");
  });
});

describe("loadActiveTemplates", () => {
  it("有効な版の指示文と版の番号を視点ごとに読む", async () => {
    const { client, calls } = fake({
      data: [
        { framework: "endo", version: 3, body: "遠藤の指示" },
        { framework: "bad", version: 1, body: "x" },
        { framework: "merged", version: 0, body: "版が不正" },
      ],
      error: null,
    });
    expect(await loadActiveTemplates(client)).toEqual({ endo: { body: "遠藤の指示", version: 3 } });
    expect(calls).toContainEqual(["from", ["analysis_templates"]]);
    expect(calls).toContainEqual(["eq", ["is_active", true]]);
  });
  it("テーブルが読めないとき（エラーでも例外でも）は空を返し、止まらない", async () => {
    expect(await loadActiveTemplates(fake({ data: null, error: { message: "x" } }).client)).toEqual({});
    expect(await loadActiveTemplates(fake(new Error("boom")).client)).toEqual({});
  });
});

describe("loadCompanyPicks", () => {
  it("戦略ごとに最新の行だけを使い、順位かスコアが無い行は候補に数えない", async () => {
    const { client } = fake({
      data: [
        { strategy: "merged", run_date: "2026-12-26", rank: 4, score: "70", reasons: [{ a: 1 }] },
        { strategy: "kiyohara", run_date: "2026-12-26", rank: null, score: 50, reasons: null },
        { strategy: "kiyohara", run_date: "2026-12-25", rank: 1, score: 90, reasons: null },
        { strategy: "endo", run_date: "2026-12-25", rank: 2, score: 66, reasons: null },
      ],
      error: null,
    });
    const r = await loadCompanyPicks(client, "13010");
    expect(r.picks).toEqual([
      { strategy: "endo", rank: 2, score: 66 },
      { strategy: "merged", rank: 4, score: 70 },
    ]);
    expect(r.mergedReasons).toEqual([{ a: 1 }]);
  });
});

describe("buildPromptsByFramework", () => {
  it("指示文が無い視点は既定の文と版 0、ある視点はその指示文と版の番号を使う", () => {
    const p = buildPromptsByFramework({
      date: "2026-12-29",
      company,
      holdings: [],
      templates: { kiyohara: { body: "清原の指示", version: 2 } },
    });
    expect(p.kiyohara).toContain("清原の指示");
    expect(p.kiyohara).toContain('"template_version": 2');
    expect(p.endo).toContain("成長性と最悪のシナリオの面から");
    expect(p.endo).toContain('"template_version": 0');
    expect(p.merged).toContain("現金に守られた成長株かどうか");
  });
});
