import type { SupabaseClient } from "@supabase/supabase-js";
import type { Strategy } from "@/lib/candidates/load";
import {
  exclusionReason,
  mergeParams,
  type PartialScreeningParams,
  type ScreeningParams,
  type StockRow,
} from "@/lib/screening/rules";

export const PAGE_SIZE = 1000;

export type ConditionVersion = {
  id: string;
  version: number;
  params: ScreeningParams;
  isActive: boolean;
  note: string | null;
  createdAt: string;
};

export type PreviewData = {
  metricDate: string | null;
  rows: StockRow[];
  /** 銘柄コード → 会社名（名前が無い銘柄は入らない） */
  names: Record<string, string>;
};

type Row = Record<string, unknown>;

const NUMERIC_FIELDS = [
  "market_cap",
  "avg_turnover_20d",
  "pbr",
  "per",
  "psr",
  "dividend_yield",
  "net_cash_ratio",
  "growth_rate",
  "op_growth",
] as const;

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 戦略ごとの条件の版を、版の新しい順に読む。params は初期値で補う。 */
export async function loadConditionVersions(
  supabase: SupabaseClient,
  strategy: Strategy,
): Promise<ConditionVersion[]> {
  const res = await supabase
    .from("screening_conditions")
    .select("id, version, params, is_active, note, created_at")
    .eq("strategy", strategy)
    .order("version", { ascending: false });
  if (res.error) throw new Error(`条件の版を読めませんでした: ${res.error.message}`);
  return ((res.data ?? []) as Row[]).map((r) => ({
    id: String(r.id),
    version: Number(r.version),
    params: mergeParams(r.params as PartialScreeningParams | null),
    isActive: r.is_active === true,
    note: (r.note as string | null) ?? null,
    createdAt: String(r.created_at),
  }));
}

type Pageable = {
  range: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

/** make() で作ったクエリを range で 1,000 行ずつ読み、全件を返す。 */
async function fetchAll(make: () => Pageable, label: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const res = await make().range(rows.length, rows.length + PAGE_SIZE - 1);
    if (res.error) throw new Error(`${label}を読めませんでした: ${res.error.message}`);
    const data = (res.data ?? []) as Row[];
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

async function countPriceDays(
  supabase: SupabaseClient,
  code: string,
  metricDate: string,
): Promise<number> {
  const res = await supabase
    .from("daily_prices")
    .select("trade_date", { count: "exact", head: true })
    .eq("code", code)
    .lte("trade_date", metricDate);
  if (res.error) throw new Error(`日足の本数を読めませんでした: ${res.error.message}`);
  return res.count ?? 0;
}

export const COUNT_CONCURRENCY = 20;

/** items を最大 limit 件まで同時に処理し、結果を入力と同じ順で返す。1 件でも失敗したらその例外を投げる。 */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * 最新営業日の metrics_daily を全件読み、market、close、price_days を付ける。
 * price_days は price_days 以外のユニバース条件を満たす銘柄だけ数え、他は 0 にする。
 * `params` はその判定に使う条件（省略時は初期値）。
 */
export async function loadPreviewData(
  supabase: SupabaseClient,
  params?: PartialScreeningParams | null,
): Promise<PreviewData> {
  const latest = await supabase
    .from("metrics_daily")
    .select("metric_date")
    .order("metric_date", { ascending: false })
    .limit(1);
  if (latest.error) throw new Error(`最新の営業日を読めませんでした: ${latest.error.message}`);
  const metricDate = (latest.data?.[0] as { metric_date: string } | undefined)?.metric_date ?? null;
  if (!metricDate) return { metricDate: null, rows: [], names: {} };

  const [metrics, stocks, prices] = await Promise.all([
    fetchAll(
      () => supabase.from("metrics_daily").select("*").eq("metric_date", metricDate).order("code"),
      "指標",
    ),
    fetchAll(() => supabase.from("stocks").select("code, market, name").order("code"), "銘柄"),
    fetchAll(
      () =>
        supabase
          .from("daily_prices")
          .select("code, close")
          .eq("trade_date", metricDate)
          .order("code"),
      "終値",
    ),
  ]);
  const market = new Map(stocks.map((s) => [String(s.code), (s.market as string | null) ?? null]));
  const names: Record<string, string> = {};
  for (const s of stocks) {
    const n = typeof s.name === "string" ? s.name.trim() : "";
    if (n) names[String(s.code)] = n;
  }
  const close = new Map(prices.map((p) => [String(p.code), num(p.close)]));
  // 日足の本数の条件だけ外して、残りのユニバース条件を判定する
  const universe = { ...mergeParams(params).universe, min_price_days: 0 };

  const rows: StockRow[] = [];
  const countTargets: StockRow[] = [];
  for (const m of metrics) {
    const code = String(m.code);
    const row: StockRow = {
      code,
      market: market.get(code) ?? null,
      close: close.get(code) ?? null,
      price_days: 0,
      temperature: (m.temperature as string | null) ?? null,
      flags: Array.isArray(m.flags) ? (m.flags as string[]) : [],
    };
    for (const f of NUMERIC_FIELDS) row[f] = num(m[f]);
    if (exclusionReason(row, universe) === null) countTargets.push(row);
    rows.push(row);
  }
  const counts = await mapLimit(countTargets, COUNT_CONCURRENCY, (r) =>
    countPriceDays(supabase, r.code, metricDate),
  );
  countTargets.forEach((r, i) => {
    r.price_days = counts[i];
  });
  return { metricDate, rows, names };
}
