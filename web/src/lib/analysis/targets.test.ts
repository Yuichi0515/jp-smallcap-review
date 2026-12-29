import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { type CandidateInput, loadTargets, selectTargets, type TargetFacts } from "./targets";

const TODAY = "2026-12-29";
const cand = (
  code: string,
  rank: number,
  score: number,
  strategy: CandidateInput["strategy"] = "kiyohara",
): CandidateInput => ({ strategy, code, name: `会社${code}`, rank, score });
const facts = (over: Partial<TargetFacts> = {}): TargetFacts => ({
  holdingCodes: new Set(),
  lastReportDate: new Map(),
  lastDisclosedDate: new Map(),
  flags: new Map(),
  tobDates: new Map(),
  ...over,
});
const codes = (r: { targets: { code: string }[] }) => r.targets.map((t) => t.code);
const one = [cand("4000", 1, 80)];
const reasonsOf = (f: TargetFacts) => selectTargets(one, TODAY, f).excluded[0]?.reasons;
const m = <T>(v: T) => new Map([["4000", v]]);

describe("選ぶ基準と並び", () => {
  it("3 位で 65.0 点は入り、4 位で 90 点、1 位で 64.9 点は入らない", () => {
    const c = [cand("1001", 3, 65.0), cand("1002", 4, 90), cand("1003", 1, 64.9)];
    expect(codes(selectTargets(c, TODAY, facts()))).toEqual(["1001"]);
  });

  it("複数の戦略で選ばれた会社は 1 件にまとめ、会社はいちばん良い順位、高いスコア、コードの順に並ぶ", () => {
    const c = [
      cand("2000", 3, 80),
      cand("2000", 1, 70, "endo"),
      cand("2000", 2, 99, "merged"),
      cand("2002", 1, 70),
      cand("2001", 1, 70, "endo"),
      cand("2003", 1, 90, "merged"),
    ];
    const r = selectTargets(c, TODAY, facts());
    expect(codes(r)).toEqual(["2003", "2000", "2001", "2002"]);
    expect(r.targets[1].picks.map((p) => p.strategy)).toEqual(["endo", "merged", "kiyohara"]);
  });
});

describe("外す会社", () => {
  it("保有中は外し、理由を付けて返す", () => {
    expect(reasonsOf(facts({ holdingCodes: new Set(["4000"]) }))).toEqual(["holding"]);
  });

  it("ちょうど 30 日前のレポートは外し、31 日前は外さない", () => {
    expect(reasonsOf(facts({ lastReportDate: m("2026-11-29") }))).toEqual(["analyzed"]);
    expect(reasonsOf(facts({ lastReportDate: m("2026-11-28") }))).toBeUndefined();
  });

  it("最後のレポートの日より後に決算が出ていれば、30 日以内でも外さない", () => {
    const lastReportDate = m("2026-12-20");
    expect(reasonsOf(facts({ lastReportDate, lastDisclosedDate: m("2026-12-21") }))).toBeUndefined();
    expect(reasonsOf(facts({ lastReportDate, lastDisclosedDate: m("2026-12-20") }))).toEqual([
      "analyzed",
    ]);
  });

  it("burning_cash か op_loss_streak があれば外す", () => {
    expect(reasonsOf(facts({ flags: m(["burning_cash"]) }))).toEqual(["warning"]);
    expect(reasonsOf(facts({ flags: m(["op_loss_streak"]) }))).toEqual(["warning"]);
    expect(reasonsOf(facts({ flags: m(["other"]) }))).toBeUndefined();
  });

  it("180 日以内の公開買付の書類があれば外し、181 日前は外さない", () => {
    expect(reasonsOf(facts({ tobDates: m(["2026-07-02"]) }))).toEqual(["tob"]);
    expect(reasonsOf(facts({ tobDates: m(["2026-07-01"]) }))).toBeUndefined();
  });
});

/** テーブルごとの行を返し、range で切る偽の Supabase。 */
function fakeSupabase(tables: Record<string, unknown[]>) {
  const inCodes: unknown[] = [];
  const client = {
    from(table: string) {
      let range: [number, number] | null = null;
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => {
          const rows = tables[table] ?? [];
          const data = range ? rows.slice(range[0], range[1] + 1) : rows.slice(0, 1);
          return Promise.resolve({ data, error: null }).then(res);
        },
      };
      for (const op of ["select", "eq", "in", "lte", "gte", "order", "limit", "range"]) {
        q[op] = (...args: unknown[]) => {
          if (op === "range") range = [args[0] as number, args[1] as number];
          if (op === "in" && table === "plans") inCodes.push(args);
          return q;
        };
      }
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, inCodes };
}

describe("loadTargets", () => {
  it("候補のコードに絞って読み、1,000 行を超える履歴も読み切る", async () => {
    const reports = Array.from({ length: 1500 }, (_, i) => ({
      code: "5001",
      created_at: i === 1200 ? "2026-12-25T00:00:00Z" : "2020-01-01T00:00:00Z",
    }));
    const row = { run_date: "2026-12-28", code: "5001", score: "80", rank: 1, stocks: { name: "甲" } };
    const { client, inCodes } = fakeSupabase({
      candidates: [row],
      analysis_reports: reports,
      metrics_daily: [{ code: "5001", metric_date: "2026-12-28", flags: [] }],
    });
    const r = await loadTargets(client, TODAY);
    expect(r.excluded.map((e) => [e.code, e.reasons])).toEqual([["5001", ["analyzed"]]]);
    expect(inCodes).toEqual([["code", ["5001"]]]);
  });
});
