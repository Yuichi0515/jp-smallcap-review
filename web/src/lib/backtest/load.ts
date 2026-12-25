import type { SupabaseClient } from "@supabase/supabase-js";

export const BACKTEST_STATUSES = ["requested", "running", "done", "failed"] as const;
export type BacktestStatus = (typeof BACKTEST_STATUSES)[number];

/** 5・10・20 日後ごとの集計。割合は 0.021 のような小数。 */
export type HorizonResult = {
  count: number;
  avg_return: number | null;
  win_rate: number | null;
  avg_excess: number | null;
  /** 小型株全体の平均との差。古い結果には無い。 */
  avg_excess_universe?: number | null;
  avg_max_drawdown: number | null;
  worst_max_drawdown: number | null;
};

/** 期間ひとつ分の結果。horizons のキーは "5"、"10"、"20"。 */
export type PeriodResult = {
  horizons: Record<string, HorizonResult>;
};

export type BacktestResults = { train: PeriodResult; test: PeriodResult };
export type BacktestRow = {
  id: string;
  strategy: string;
  conditionId: string | null;
  status: BacktestStatus;
  trainFrom: string;
  trainTo: string;
  testFrom: string;
  testTo: string;
  results: BacktestResults | null;
  error: string | null;
  requestedAt: string;
  finishedAt: string | null;
};

type RawBacktest = {
  id: string;
  strategy: string;
  condition_id: string | null;
  status: string;
  train_from: string;
  train_to: string;
  test_from: string;
  test_to: string;
  results: BacktestResults | null;
  error: string | null;
  requested_at: string;
  finished_at: string | null;
};

/** 戦略ごとの過去検証を新しい順に読む（RLS で自分の分だけ返る）。 */
export async function loadBacktests(
  supabase: SupabaseClient,
  strategy: string,
): Promise<BacktestRow[]> {
  const res = await supabase
    .from("backtests")
    .select(
      "id, strategy, condition_id, status, train_from, train_to, test_from, test_to, results, error, requested_at, finished_at",
    )
    .eq("strategy", strategy)
    .order("requested_at", { ascending: false });
  if (res.error) throw new Error(`過去検証を読めませんでした: ${res.error.message}`);
  const raw = (res.data ?? []) as unknown as RawBacktest[];
  return raw
    .filter((b) => (BACKTEST_STATUSES as readonly string[]).includes(b.status))
    .map((b) => ({
      id: b.id,
      strategy: b.strategy,
      conditionId: b.condition_id,
      status: b.status as BacktestStatus,
      trainFrom: b.train_from,
      trainTo: b.train_to,
      testFrom: b.test_from,
      testTo: b.test_to,
      results: b.results,
      error: b.error,
      requestedAt: b.requested_at,
      finishedAt: b.finished_at,
    }));
}

/** metrics_daily にある最初と最後の日付。データが無ければ null。 */
export async function loadMetricRange(
  supabase: SupabaseClient,
): Promise<{ first: string; last: string } | null> {
  const edge = async (ascending: boolean) => {
    const res = await supabase
      .from("metrics_daily")
      .select("metric_date")
      .order("metric_date", { ascending })
      .limit(1);
    if (res.error) throw new Error(`指標の期間を読めませんでした: ${res.error.message}`);
    return (res.data?.[0] as { metric_date: string } | undefined)?.metric_date ?? null;
  };
  const [first, last] = await Promise.all([edge(true), edge(false)]);
  return first && last ? { first, last } : null;
}

export type FormatKind = "percent" | "rate";

/** 表示用に整える。percent は小数 1 桁で符号つき、rate（勝率）は整数の %、null は「—」。 */
export function formatResult(value: number | null | undefined, kind: FormatKind): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (kind === "rate") return `${Math.round(value * 100)}%`;
  const pct = Math.round(value * 1000) / 10 + 0;
  const text = pct.toFixed(1);
  return pct > 0 ? `+${text}%` : `${text}%`;
}
