import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { type CandidateInput, loadTargets, selectTargets, type TargetFacts } from "./targets";

const TODAY = "2026-12-29";

const cand = (
  code: string,
  rank: number | null,
  score: number | null,
  strategy: CandidateInput["strategy"] = "kiyohara",
): CandidateInput => ({ strategy, code, name: `会社${code}`, rank, score });

function facts(over: Partial<TargetFacts> = {}): TargetFacts {
  return {
    holdingCodes: new Set(),
    lastReportDate: new Map(),
    lastDisclosedDate: new Map(),
    flags: new Map(),
    tobDates: new Map(),
    ...over,
  };
}

const codes = (r: { targets: { code: string }[] }) => r.targets.map((t) => t.code);

describe("選ぶ基準（順位 3 位以内かつスコア 65 以上）", () => {
  it("3 位で 65.0 点は入り、4 位で 90 点、1 位で 64.9 点は入らない", () => {
    const r = selectTargets(
      [cand("1001", 3, 65.0), cand("1002", 4, 90), cand("1003", 1, 64.9)],
      TODAY,
      facts(),
    );
    expect(codes(r)).toEqual(["1001"]);
  });
});

describe("会社ごとにまとめる", () => {
  it("複数の戦略で選ばれた会社は 1 件にまとめ、戦略・順位・スコアを良い順に並べる", () => {
    const r = selectTargets(
      [cand("2000", 3, 80, "kiyohara"), cand("2000", 1, 70, "endo"), cand("2000", 2, 99, "merged")],
      TODAY,
      facts(),
    );
    expect(r.targets).toHaveLength(1);
    expect(r.targets[0].picks.map((p) => p.strategy)).toEqual(["endo", "merged", "kiyohara"]);
  });

  it("会社の並びは、いちばん良い順位、スコアの高い順、銘柄コードの順", () => {
    const r = selectTargets(
      [
        cand("3003", 2, 70),
        cand("3002", 1, 70),
        cand("3001", 1, 70, "endo"),
        cand("3004", 1, 90, "merged"),
      ],
      TODAY,
      facts(),
    );
    expect(codes(r)).toEqual(["3004", "3001", "3002", "3003"]);
  });
});

describe("外す会社", () => {
  const one = [cand("4000", 1, 80)];
  const reasonsOf = (f: TargetFacts) => selectTargets(one, TODAY, f).excluded[0]?.reasons;

  it("保有中は外し、理由は holding", () => {
    expect(reasonsOf(facts({ holdingCodes: new Set(["4000"]) }))).toEqual(["holding"]);
  });

  it("ちょうど 30 日前のレポートは外し、31 日前は外さない", () => {
    expect(reasonsOf(facts({ lastReportDate: new Map([["4000", "2026-11-29"]]) }))).toEqual([
      "analyzed",
    ]);
    const r = selectTargets(
      one,
      TODAY,
      facts({ lastReportDate: new Map([["4000", "2026-11-28"]]) }),
    );
    expect(codes(r)).toEqual(["4000"]);
  });

  it("最後のレポートの日より後に決算が出ていれば、30 日以内でも外さない", () => {
    const report = new Map([["4000", "2026-12-20"]]);
    const after = selectTargets(
      one,
      TODAY,
      facts({ lastReportDate: report, lastDisclosedDate: new Map([["4000", "2026-12-21"]]) }),
    );
    expect(codes(after)).toEqual(["4000"]);
    const same = selectTargets(
      one,
      TODAY,
      facts({ lastReportDate: report, lastDisclosedDate: new Map([["4000", "2026-12-20"]]) }),
    );
    expect(codes(same)).toEqual([]);
  });

  it("burning_cash か op_loss_streak があれば外し、理由は warning", () => {
    expect(reasonsOf(facts({ flags: new Map([["4000", ["burning_cash"]]]) }))).toEqual(["warning"]);
    expect(reasonsOf(facts({ flags: new Map([["4000", ["op_loss_streak"]]]) }))).toEqual([
      "warning",
    ]);
    expect(reasonsOf(facts({ flags: new Map([["4000", ["other"]]]) }))).toBeUndefined();
  });

  it("180 日以内の公開買付の書類があれば外し、181 日前は外さない", () => {
    expect(reasonsOf(facts({ tobDates: new Map([["4000", ["2026-07-02"]]]) }))).toEqual(["tob"]);
    expect(reasonsOf(facts({ tobDates: new Map([["4000", ["2026-07-01"]]]) }))).toBeUndefined();
  });

  it("複数の理由が重なったら、すべて付けて返す", () => {
    expect(
      reasonsOf(
        facts({
          holdingCodes: new Set(["4000"]),
          flags: new Map([["4000", ["burning_cash"]]]),
        }),
      ),
    ).toEqual(["holding", "warning"]);
  });
});

type Op = [string, unknown[]];

/** テーブルごとの行を返し、range で切る偽の Supabase。 */
function fakeSupabase(tables: Record<string, unknown[]>) {
  const calls: { table: string; ops: Op[] }[] = [];
  const client = {
    from(table: string) {
      const ops: Op[] = [];
      calls.push({ table, ops });
      let range: [number, number] | null = null;
      let limit: number | null = null;
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => {
          let rows = tables[table] ?? [];
          if (range) rows = rows.slice(range[0], range[1] + 1);
          else if (limit !== null) rows = rows.slice(0, limit);
          return Promise.resolve({ data: rows, error: null }).then(res);
        },
      };
      for (const op of ["select", "eq", "in", "lte", "gte", "order", "limit", "range"]) {
        q[op] = (...args: unknown[]) => {
          ops.push([op, args]);
          if (op === "range") range = [args[0] as number, args[1] as number];
          if (op === "limit") limit = args[0] as number;
          return q;
        };
      }
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe("loadTargets", () => {
  it("候補のコードに絞って読み、1,000 行を超える履歴も読み切る", async () => {
    const reports = Array.from({ length: 1500 }, (_, i) => ({
      code: "5001",
      created_at: i === 1200 ? "2026-12-25T00:00:00Z" : "2020-01-01T00:00:00Z",
    }));
    const { client, calls } = fakeSupabase({
      candidates: [
        { run_date: "2026-12-28", code: "5001", score: "80", rank: 1, stocks: { name: "甲" } },
        { run_date: "2026-12-28", code: "5002", score: 70, rank: 2, stocks: [{ name: "乙" }] },
      ],
      plans: [],
      analysis_reports: reports,
      financial_statements: [],
      metrics_daily: [{ code: "5002", metric_date: "2026-12-28", flags: ["burning_cash"] }],
      edinet_documents: [],
    });
    const r = await loadTargets(client, TODAY);
    expect(r.targets).toEqual([]);
    expect(r.excluded.map((e) => [e.code, e.reasons])).toEqual([
      ["5001", ["analyzed"]],
      ["5002", ["warning"]],
    ]);
    const inCodes = calls
      .filter((c) => c.table === "plans")
      .flatMap((c) => c.ops.filter(([op]) => op === "in").map(([, a]) => a));
    expect(inCodes).toEqual([["code", ["5001", "5002"]]]);
  });
});
