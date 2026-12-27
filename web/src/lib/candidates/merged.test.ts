import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { formatMergedReasons, formatReasons } from "./format";
import {
  CANDIDATE_STRATEGIES,
  CANDIDATE_STRATEGY_LABELS,
  loadCandidates,
  parseCandidateStrategy,
  parseStrategy,
  STRATEGIES,
} from "./load";

type Op = [string, unknown[]];

/** from(table) ごとに、順番に返す結果を決めるだけの偽の Supabase。呼び出しは calls に残す。 */
function fakeSupabase(results: Record<string, { data: unknown; error: unknown }[]>) {
  const calls: { table: string; ops: Op[] }[] = [];
  const client = {
    from(table: string) {
      const ops: Op[] = [];
      calls.push({ table, ops });
      const result = results[table].shift()!;
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "eq", "in", "order", "limit"]) {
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

describe("候補の画面の戦略（合流）", () => {
  it("切り替えは清原流、遠藤流、合流の順で、?strategy=merged を受け付ける", () => {
    expect(CANDIDATE_STRATEGIES).toEqual(["kiyohara", "endo", "merged"]);
    expect(CANDIDATE_STRATEGIES.map((s) => CANDIDATE_STRATEGY_LABELS[s])).toEqual([
      "清原流",
      "遠藤流",
      "合流",
    ]);
    expect(parseCandidateStrategy("merged")).toBe("merged");
    expect(parseCandidateStrategy("endo")).toBe("endo");
    expect(parseCandidateStrategy("xxx")).toBe("kiyohara");
    expect(parseCandidateStrategy(undefined)).toBe("kiyohara");
  });

  it("/tuning の STRATEGIES は清原流と遠藤流のまま変えない", () => {
    expect(STRATEGIES).toEqual(["kiyohara", "endo"]);
    expect(parseStrategy("merged")).toBe("kiyohara");
  });

  it("合流の最新の候補を順位順に読む", async () => {
    const { client, calls } = fakeSupabase({
      candidates: [
        { data: [{ run_date: "2026-12-11" }], error: null },
        {
          data: [
            { code: "2", score: 50, rank: 2, reasons: [], stocks: { name: "B" } },
            { code: "1", score: 60, rank: 1, reasons: [], stocks: { name: "A" } },
          ],
          error: null,
        },
      ],
      metrics_daily: [{ data: [], error: null }],
    });
    const r = await loadCandidates(client, "merged");
    expect(r.rows.map((x) => x.code)).toEqual(["1", "2"]);
    expect(calls[0].ops).toContainEqual(["eq", ["strategy", "merged"]]);
  });

  it("合流の候補が無ければ空（画面は「まだ候補がありません」）", async () => {
    const { client } = fakeSupabase({ candidates: [{ data: [], error: null }] });
    expect(await loadCandidates(client, "merged")).toEqual({ runDate: null, rows: [] });
  });
});

describe("formatMergedReasons", () => {
  const reasons = [
    { kind: "metric", metric: "cash_adjusted_per", value: 8, points: 27.5 },
    { kind: "metric", metric: "future_score", value: 60, points: 21.04 },
    { kind: "penalty", metric: "growth_rate", value: 0.02, points: -10 },
    { kind: "future", metric: "listed_years", value: 3, result: "当てはまる", points: 25 },
    { kind: "future", metric: "owner_ratio", value: 0.01, result: "当てはまらない", points: 0 },
    { kind: "future", metric: "founder_active", value: true, result: "当てはまる", points: 25 },
    { kind: "future", metric: "uptrend", value: {}, result: "不明", points: 0 },
  ];

  it("指標・減点を点数つきで、将来性は「当てはまる」だけを点数なしで並べる", () => {
    expect(formatMergedReasons(reasons)).toBe(
      "現金を除いた PER 27.5点、将来性 21点、売上成長が下限未満 −10点／将来性: 上場 5 年以内、創業社長",
    );
  });
  it("当てはまる将来性が無ければ「／将来性:」を出さない", () => {
    expect(formatMergedReasons([reasons[0]])).toBe("現金を除いた PER 27.5点");
  });
  it("配列でなければ空文字、形が違う要素は読み飛ばす", () => {
    expect(formatMergedReasons(null)).toBe("");
    expect(formatMergedReasons([1, null, { kind: "metric" }])).toBe("");
  });
  it("清原流・遠藤流の formatReasons の表示は変わらない", () => {
    expect(formatReasons([{ metric: "pbr", value: 0.8, points: 2 }])).toBe("pbr（2点）");
  });
});
