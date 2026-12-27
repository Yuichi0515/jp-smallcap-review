import type { SupabaseClient } from "@supabase/supabase-js";

export const STRATEGIES = ["kiyohara", "endo"] as const;
export type Strategy = (typeof STRATEGIES)[number];

export const STRATEGY_LABELS: Record<Strategy, string> = {
  kiyohara: "清原流",
  endo: "遠藤流",
};

/** URL の strategy を検証する。不正・未指定は清原流。 */
export function parseStrategy(value: string | string[] | undefined): Strategy {
  return value === "endo" ? "endo" : "kiyohara";
}

/** 候補の画面の戦略。チューニングの STRATEGIES に合流を足したもの（清原流、遠藤流、合流の順）。 */
export const CANDIDATE_STRATEGIES = [...STRATEGIES, "merged"] as const;
export type CandidateStrategy = (typeof CANDIDATE_STRATEGIES)[number];

export const CANDIDATE_STRATEGY_LABELS: Record<CandidateStrategy, string> = {
  ...STRATEGY_LABELS,
  merged: "合流",
};

/** 候補の画面の strategy を検証する。不正・未指定は清原流。 */
export function parseCandidateStrategy(value: string | string[] | undefined): CandidateStrategy {
  return value === "merged" ? "merged" : parseStrategy(value);
}

export type CandidateRow = {
  code: string;
  name: string | null;
  score: number | null;
  rank: number | null;
  marketCap: number | null;
  avgTurnover20d: number | null;
  kiyoharaLevel: string | null;
  temperature: string | null;
  reasons: unknown;
};

export type CandidatesResult = {
  runDate: string | null;
  rows: CandidateRow[];
};

type RawCandidate = {
  code: string;
  score: number | string | null;
  rank: number | null;
  reasons: unknown;
  stocks: { name: string } | { name: string }[] | null;
};

type RawMetric = {
  code: string;
  market_cap: number | string | null;
  avg_turnover_20d: number | string | null;
  kiyohara_level: string | null;
  temperature: string | null;
};

/** 数値列は文字列で返ることがあるので数値にそろえる。 */
function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 候補の行と指標を、画面に出す形に整える。順位の昇順（順位なしは最後）。 */
export function buildRows(candidates: RawCandidate[], metrics: RawMetric[]): CandidateRow[] {
  const byCode = new Map(metrics.map((m) => [m.code, m]));
  return candidates
    .map((c) => {
      const m = byCode.get(c.code);
      const stock = Array.isArray(c.stocks) ? c.stocks[0] : c.stocks;
      return {
        code: c.code,
        name: stock?.name ?? null,
        score: num(c.score),
        rank: num(c.rank),
        marketCap: num(m?.market_cap),
        avgTurnover20d: num(m?.avg_turnover_20d),
        kiyoharaLevel: m?.kiyohara_level ?? null,
        temperature: m?.temperature ?? null,
        reasons: c.reasons,
      };
    })
    .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
}

/** 戦略ごとに最新の run_date の候補を取り、同じ日の metrics_daily と合わせる。 */
export async function loadCandidates(
  supabase: SupabaseClient,
  strategy: CandidateStrategy,
): Promise<CandidatesResult> {
  const latest = await supabase
    .from("candidates")
    .select("run_date")
    .eq("strategy", strategy)
    .order("run_date", { ascending: false })
    .limit(1);
  if (latest.error) throw new Error(`候補の実行日を読めませんでした: ${latest.error.message}`);
  const runDate = (latest.data?.[0] as { run_date: string } | undefined)?.run_date ?? null;
  if (!runDate) return { runDate: null, rows: [] };

  const cands = await supabase
    .from("candidates")
    .select("code, score, rank, reasons, stocks(name)")
    .eq("strategy", strategy)
    .eq("run_date", runDate)
    .order("rank", { ascending: true });
  if (cands.error) throw new Error(`候補を読めませんでした: ${cands.error.message}`);
  const candidates = (cands.data ?? []) as unknown as RawCandidate[];
  if (candidates.length === 0) return { runDate, rows: [] };

  const mets = await supabase
    .from("metrics_daily")
    .select("code, market_cap, avg_turnover_20d, kiyohara_level, temperature")
    .eq("metric_date", runDate)
    .in(
      "code",
      candidates.map((c) => c.code),
    );
  if (mets.error) throw new Error(`指標を読めませんでした: ${mets.error.message}`);

  return { runDate, rows: buildRows(candidates, (mets.data ?? []) as unknown as RawMetric[]) };
}
