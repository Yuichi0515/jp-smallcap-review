import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChartPoint } from "./chart";

export const CHART_DAYS = 120;
export const HORIZONS = ["1d", "5d", "20d", "long"] as const;
export const HORIZON_LABELS: Record<string, string> = {
  "1d": "1 日",
  "5d": "5 日",
  "20d": "20 日",
  long: "長期",
};

export type StockMetrics = {
  metricDate: string;
  marketCap: number | null;
  per: number | null;
  pbr: number | null;
  psr: number | null;
  dividendYield: number | null;
  payoutRatio: number | null;
  growthRate: number | null;
  opGrowth: number | null;
  avgTurnover20d: number | null;
  temperature: string | null;
  position52w: number | null;
  netCashUltimate: number | null;
  netCashRatio: number | null;
  /** ネットキャッシュに使った決算の期末日（YYYY-MM-DD）。無ければ null */
  netCashAsOf: string | null;
  kiyoharaLevel: string | null;
  flags: string[];
};

export type PendingForecast = {
  horizon: string;
  dueDate: string;
  rangeLow: number | null;
  rangeHigh: number | null;
};

export type HorizonStat = { horizon: string; total: number; hits: number; hitRate: number };

export type StockDetail = {
  code: string;
  name: string;
  market: string | null;
  metrics: StockMetrics | null;
  prices: ChartPoint[];
  pending: PendingForecast[];
  stats: HorizonStat[];
};

type Row = Record<string, unknown>;

/** 数値列は文字列で返ることがあるので数値にそろえる。 */
function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** flags は文字列の配列を想定。文字列でない要素は JSON にして出し、配列でなければ空。 */
function toFlags(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((f) => (typeof f === "string" ? f : JSON.stringify(f)));
}

/** 日付列（YYYY-MM-DD）を文字列で返す。空や日付でない値は null。 */
export function asOfDate(v: unknown): string | null {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
}

export function buildMetrics(row: Row | undefined): StockMetrics | null {
  if (!row) return null;
  return {
    metricDate: String(row.metric_date),
    marketCap: num(row.market_cap),
    per: num(row.per),
    pbr: num(row.pbr),
    psr: num(row.psr),
    dividendYield: num(row.dividend_yield),
    payoutRatio: num(row.payout_ratio),
    growthRate: num(row.growth_rate),
    opGrowth: num(row.op_growth),
    avgTurnover20d: num(row.avg_turnover_20d),
    temperature: (row.temperature as string | null) ?? null,
    position52w: num(row.position_52w),
    netCashUltimate: num(row.net_cash_ultimate),
    netCashRatio: num(row.net_cash_ratio),
    netCashAsOf: asOfDate(row.net_cash_as_of),
    kiyoharaLevel: (row.kiyohara_level as string | null) ?? null,
    flags: toFlags(row.flags),
  };
}

/** 新しい順で取った終値を、古い順の ChartPoint にする。終値が無い日は除く。 */
export function buildPrices(rows: Row[]): ChartPoint[] {
  return rows
    .flatMap((r) => {
      const close = num(r.close);
      return close === null ? [] : [{ date: String(r.trade_date), close }];
    })
    .reverse();
}

/** 答え合わせ前（verdict が無い）の見通しを期日の昇順で、済みの見通しを時間軸ごとに集計する。 */
export function summarizeForecasts(rows: Row[]): {
  pending: PendingForecast[];
  stats: HorizonStat[];
} {
  const pending = rows
    .filter((r) => !r.verdict)
    .map((r) => ({
      horizon: String(r.horizon),
      dueDate: String(r.due_date),
      rangeLow: num(r.range_low),
      rangeHigh: num(r.range_high),
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const stats = HORIZONS.flatMap((horizon) => {
    const done = rows.filter((r) => r.horizon === horizon && r.verdict);
    if (done.length === 0) return [];
    const hits = done.filter((r) => r.verdict === "hit").length;
    return [{ horizon, total: done.length, hits, hitRate: hits / done.length }];
  });
  return { pending, stats };
}

/** 銘柄が無ければ null（画面側で 404 にする）。forecasts は RLS でログイン中のユーザーの行だけ返る。 */
export async function loadStockDetail(
  supabase: SupabaseClient,
  code: string,
): Promise<StockDetail | null> {
  const stock = await supabase
    .from("stocks")
    .select("code, name, market")
    .eq("code", code)
    .limit(1);
  if (stock.error) throw new Error(`銘柄を読めませんでした: ${stock.error.message}`);
  const s = (stock.data?.[0] ?? undefined) as Row | undefined;
  if (!s) return null;

  const [met, px, fc] = await Promise.all([
    supabase
      .from("metrics_daily")
      .select("*")
      .eq("code", code)
      .order("metric_date", { ascending: false })
      .limit(1),
    supabase
      .from("adjusted_prices")
      .select("trade_date, close")
      .eq("code", code)
      .order("trade_date", { ascending: false })
      .limit(CHART_DAYS),
    supabase
      .from("forecasts")
      .select("horizon, due_date, range_low, range_high, verdict")
      .eq("code", code),
  ]);
  if (met.error) throw new Error(`指標を読めませんでした: ${met.error.message}`);
  if (px.error) throw new Error(`株価を読めませんでした: ${px.error.message}`);
  if (fc.error) throw new Error(`見通しを読めませんでした: ${fc.error.message}`);

  return {
    code: String(s.code),
    name: String(s.name),
    market: (s.market as string | null) ?? null,
    metrics: buildMetrics((met.data?.[0] ?? undefined) as Row | undefined),
    prices: buildPrices((px.data ?? []) as Row[]),
    ...summarizeForecasts((fc.data ?? []) as Row[]),
  };
}
