import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  type CandidateInput,
  loadTargets,
  selectTargets,
  type TargetFacts,
  type TargetMetrics,
} from "./targets";

const TODAY = "2026-12-29";
const D0 = "2026-12-28";
const D1 = "2026-12-25";
const D2 = "2026-12-24";
const cand = (
  code: string,
  rank: number,
  score: number,
  strategy: CandidateInput["strategy"] = "kiyohara",
  runDate = D0,
): CandidateInput => ({ runDate, strategy, code, name: `会社${code}`, rank, score });
const good: TargetMetrics = { volumeRatio: 1.2, maGap25d: 0.001, temperature: "平常", opGrowth: 0.1, growthRate: 0.1, per: 12 };
const facts = (over: Partial<TargetFacts> = {}): TargetFacts => ({
  holdingCodes: new Set(),
  lastReportDate: new Map(),
  lastDisclosedDate: new Map(),
  flags: new Map(),
  tobDates: new Map(),
  metrics: new Map(),
  ...over,
});
/** 4000 を 3 日連続で候補に出す。 */
const streak3 = () => [cand("4000", 1, 80), cand("4000", 1, 80, "kiyohara", D1), cand("4000", 1, 80, "kiyohara", D2)];
const okFacts = (over: Partial<TargetFacts> = {}) => facts({ metrics: new Map([["4000", good]]), ...over });
const withMetrics = (m: Partial<TargetMetrics>) => okFacts({ metrics: new Map([["4000", { ...good, ...m }]]) });
const codes = (r: { targets: { code: string }[] }) => r.targets.map((t) => t.code);
const reasonsOf = (f: TargetFacts) => selectTargets(streak3(), TODAY, f).excluded[0]?.reasons;
const m = <T>(v: T) => new Map([["4000", v]]);

describe("選ぶ範囲と並び", () => {
  it("基準日の最高スコアが 65.0 以上なら見て、64.9 なら見ない。順位は問わない", () => {
    const c = [cand("1001", 9, 65.0), cand("1002", 1, 64.9), cand("1003", 40, 90)];
    const r = selectTargets(c, TODAY, facts());
    expect(r.waiting.map((w) => w.code)).toEqual(["1001", "1003"]);
  });

  it("基準日に候補が無い戦略の、古い run_date の候補は使わない", () => {
    const c = [cand("1001", 1, 80, "kiyohara", D0), cand("1002", 1, 99, "endo", D1)];
    const r = selectTargets(c, TODAY, facts());
    expect(r.waiting.map((w) => w.code)).toEqual(["1001"]);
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
    expect(r.waiting.map((w) => w.code)).toEqual(["2003", "2000", "2001", "2002"]);
    expect(r.waiting[1].picks.map((p) => p.strategy)).toEqual(["endo", "merged", "kiyohara"]);
  });
});

describe("連続の数え方", () => {
  it("3 日連続なら満たし、2 日なら満たさない", () => {
    expect(codes(selectTargets(streak3(), TODAY, okFacts()))).toEqual(["4000"]);
    const r = selectTargets(streak3().slice(0, 2), TODAY, okFacts());
    expect(r.waiting[0]).toMatchObject({ streak: 2, unmet: ["streak"] });
  });

  it("営業日は全戦略の run_date の和集合で、戦略が日によって違っても続いているとみなす", () => {
    const c = [cand("4000", 1, 80), cand("4000", 1, 80, "endo", D1), cand("4000", 1, 80, "merged", D2)];
    expect(selectTargets(c, TODAY, okFacts()).targets[0].streak).toBe(3);
  });

  it("間の 1 日が抜けたら、そこで数え直す", () => {
    const c = [cand("4000", 1, 80), cand("4000", 1, 80, "kiyohara", D2), cand("9999", 1, 10, "kiyohara", D1)];
    expect(selectTargets(c, TODAY, okFacts()).waiting[0].streak).toBe(1);
  });

});

describe("熱量と利益の裏付け", () => {
  const unmetOf = (f: TargetFacts) => selectTargets(streak3(), TODAY, f).waiting[0]?.unmet;

  it("出来高比 1.2、乖離 0.001 は満たし、1.19 または乖離 0 は満たさない", () => {
    expect(unmetOf(withMetrics({}))).toBeUndefined();
    expect(unmetOf(withMetrics({ volumeRatio: 1.19 }))).toEqual(["heat"]);
    expect(unmetOf(withMetrics({ maGap25d: 0 }))).toEqual(["heat"]);
    expect(unmetOf(withMetrics({ temperature: "過熱" }))).toEqual(["heat"]);
  });

  it("営業利益成長と売上成長がどちらも 0.1 なら満たし、どちらかが 0.099 または per が null なら満たさない", () => {
    expect(unmetOf(withMetrics({}))).toBeUndefined();
    expect(unmetOf(withMetrics({ opGrowth: 0.099 }))).toEqual(["profit"]);
    expect(unmetOf(withMetrics({ growthRate: 0.099 }))).toEqual(["profit"]);
    expect(unmetOf(withMetrics({ per: null }))).toEqual(["profit"]);
  });

  it("指標の値が null のとき、または指標の行が無いときは、満たさない", () => {
    expect(unmetOf(withMetrics({ volumeRatio: null }))).toEqual(["heat"]);
    expect(unmetOf(withMetrics({ maGap25d: null }))).toEqual(["heat"]);
    expect(unmetOf(withMetrics({ opGrowth: null }))).toEqual(["profit"]);
    expect(unmetOf(facts())).toEqual(["heat", "profit"]);
  });

  it("満たさないしきい値は、連続日数とともに waiting で返す", () => {
    const r = selectTargets(streak3().slice(0, 2), TODAY, withMetrics({ volumeRatio: 1, per: null }));
    expect(r).toMatchObject({ targets: [], excluded: [] });
    expect(r.waiting[0]).toMatchObject({ code: "4000", streak: 2, unmet: ["streak", "heat", "profit"] });
  });
});

describe("外す会社", () => {
  it("保有中は外し、理由を付けて返す", () => {
    expect(reasonsOf(okFacts({ holdingCodes: new Set(["4000"]) }))).toEqual(["holding"]);
  });

  it("ちょうど 30 日前のレポートは外し、31 日前は外さない", () => {
    expect(reasonsOf(okFacts({ lastReportDate: m("2026-11-29") }))).toEqual(["analyzed"]);
    expect(reasonsOf(okFacts({ lastReportDate: m("2026-11-28") }))).toBeUndefined();
  });

  it("最後のレポートの日より後に決算が出ていれば、30 日以内でも外さない", () => {
    const lastReportDate = m("2026-12-20");
    expect(reasonsOf(okFacts({ lastReportDate, lastDisclosedDate: m("2026-12-21") }))).toBeUndefined();
    expect(reasonsOf(okFacts({ lastReportDate, lastDisclosedDate: m("2026-12-20") }))).toEqual(["analyzed"]);
  });

  it("burning_cash か op_loss_streak があれば外す", () => {
    expect(reasonsOf(okFacts({ flags: m(["burning_cash"]) }))).toEqual(["warning"]);
    expect(reasonsOf(okFacts({ flags: m(["op_loss_streak"]) }))).toEqual(["warning"]);
    expect(reasonsOf(okFacts({ flags: m(["other"]) }))).toBeUndefined();
  });

  it("180 日以内の公開買付の書類があれば外し、181 日前は外さない", () => {
    expect(reasonsOf(okFacts({ tobDates: m(["2026-07-02"]) }))).toEqual(["tob"]);
    expect(reasonsOf(okFacts({ tobDates: m(["2026-07-01"]) }))).toBeUndefined();
  });

  it("25 日線との乖離が -0.4 以下なら株式分割の可能性として外し、-0.39 なら外さない", () => {
    expect(reasonsOf(withMetrics({ maGap25d: -0.4 }))).toEqual(["split"]);
    expect(reasonsOf(withMetrics({ maGap25d: -0.39 }))).toBeUndefined();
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

  it("直近 10 回分の run_date の候補を読み、連続日数を数えて、しきい値を満たす会社を返す", async () => {
    const days = Array.from({ length: 12 }, (_, i) => `2026-12-${String(28 - i).padStart(2, "0")}`);
    const rows = days.flatMap((d) =>
      Array.from({ length: 200 }, (_, i) => ({
        run_date: d,
        code: i === 0 ? "6001" : `7${String(i).padStart(3, "0")}`,
        score: i === 0 ? "80" : "10",
        rank: i + 1,
        stocks: { name: "乙" },
      })),
    );
    const { client } = fakeSupabase({
      candidates: rows,
      metrics_daily: [
        { code: "6001", metric_date: "2026-12-28", flags: [], volume_ratio: "1.5", ma_gap_25d: "0.02", temperature: "平常", op_growth: "0.2", growth_rate: "0.2", per: "10" },
      ],
    });
    const r = await loadTargets(client, TODAY);
    expect(r.targets.map((t) => [t.code, t.streak])).toEqual([["6001", 10]]);
  });
});
