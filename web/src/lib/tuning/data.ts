import type { SupabaseClient } from "@supabase/supabase-js";
import type { Strategy } from "@/lib/candidates/load";
import {
  exclusionReason,
  mergeParams,
  screen,
  type Candidate,
  type PartialScreeningParams,
  type ScreeningParams,
  type StockRow,
} from "@/lib/screening/rules";

export const PAGE_SIZE = 1000; // Supabase の REST が 1 回で返す上限
const COUNT_CONCURRENCY = 10;

export type ConditionVersion = {
  id: string;
  version: number;
  isActive: boolean;
  note: string | null;
  createdAt: string;
  params: PartialScreeningParams;
};

type Row = Record<string, unknown>;

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

/** 戦略ごとの条件セットの版を、新しい版から順に返す。 */
export async function listVersions(
  supabase: SupabaseClient,
  strategy: Strategy,
): Promise<ConditionVersion[]> {
  const { data, error } = await supabase
    .from("screening_conditions")
    .select("id, version, is_active, note, created_at, params")
    .eq("strategy", strategy)
    .order("version", { ascending: false });
  if (error) fail("条件の版を読めませんでした", error);
  return ((data ?? []) as Row[]).map((r) => ({
    id: String(r.id),
    version: Number(r.version),
    isActive: r.is_active === true,
    note: (r.note as string | null) ?? null,
    createdAt: String(r.created_at),
    params: (r.params ?? {}) as PartialScreeningParams,
  }));
}

/** range でページングして全件読む。 */
async function fetchAll(
  makeQuery: () => { range(from: number, to: number): PromiseLike<{ data: unknown; error: { message: string } | null }> },
  what: string,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const { data, error } = await makeQuery().range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) fail(what, error);
    const page = (data ?? []) as Row[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function countPriceDays(supabase: SupabaseClient, code: string, date: string): Promise<number> {
  const { count, error } = await supabase
    .from("daily_prices")
    .select("trade_date", { count: "exact", head: true })
    .eq("code", code)
    .lte("trade_date", date);
  if (error) fail("日足の本数を数えられませんでした", error);
  return count ?? 0;
}

/**
 * 最新の metrics_daily の日の全銘柄に、market、close、price_days を付けて返す。
 * price_days は、`universes` のどれかで price_days 以外の条件を満たす銘柄だけ数え、他は 0（バッチと同じ）。
 */
export async function loadPreviewRows(
  supabase: SupabaseClient,
  universes: ScreeningParams["universe"][],
): Promise<{ metricDate: string | null; rows: StockRow[] }> {
  const latest = await supabase
    .from("metrics_daily")
    .select("metric_date")
    .order("metric_date", { ascending: false })
    .limit(1);
  if (latest.error) fail("最新の指標の日を読めませんでした", latest.error);
  const metricDate = (latest.data?.[0] as { metric_date: string } | undefined)?.metric_date ?? null;
  if (!metricDate) return { metricDate: null, rows: [] };

  const metrics = await fetchAll(
    () => supabase.from("metrics_daily").select("*").eq("metric_date", metricDate).order("code"),
    "指標を読めませんでした",
  );
  const stocks = await fetchAll(
    () => supabase.from("stocks").select("code, market").order("code"),
    "銘柄を読めませんでした",
  );
  const prices = await fetchAll(
    () => supabase.from("daily_prices").select("code, close").eq("trade_date", metricDate).order("code"),
    "終値を読めませんでした",
  );
  const market = new Map(stocks.map((s) => [String(s.code), (s.market as string | null) ?? null]));
  const close = new Map(prices.map((p) => [String(p.code), num(p.close)]));
  const relaxed = universes.map((u) => ({ ...u, min_price_days: 0 }));

  const rows: StockRow[] = metrics.map((m) => {
    const code = String(m.code);
    const row = {
      ...m,
      code,
      market: market.get(code) ?? null,
      close: close.get(code) ?? null,
      price_days: 0,
    } as unknown as StockRow;
    for (const k of Object.keys(m)) {
      if (k !== "code" && typeof m[k] === "string" && m[k] !== "" && Number.isFinite(Number(m[k]))) {
        (row as Record<string, unknown>)[k] = Number(m[k]); // numeric 列は文字列で返る
      }
    }
    return row;
  });
  const targets = rows.filter((r) => relaxed.some((u) => exclusionReason(r, u) === null));
  for (let i = 0; i < targets.length; i += COUNT_CONCURRENCY) {
    await Promise.all(
      targets.slice(i, i + COUNT_CONCURRENCY).map(async (r) => {
        r.price_days = await countPriceDays(supabase, r.code, metricDate);
      }),
    );
  }
  return { metricDate, rows };
}

export type Preview = {
  metricDate: string;
  universeCount: number;
  candidates: Candidate[];
  entered: string[];
  left: string[];
};

/** 編集した条件と有効な版の両方に当て、該当数、候補、入れ替わりを返す。 */
export function buildPreview(
  metricDate: string,
  rows: StockRow[],
  strategy: Strategy,
  edited: PartialScreeningParams,
  active: PartialScreeningParams | null,
): Preview {
  const pick = (p: PartialScreeningParams) => {
    const full = mergeParams(p);
    const r = screen(rows, { universe: full.universe, [strategy]: full[strategy] });
    return { universe: r.universe.length, candidates: r[strategy] };
  };
  const next = pick(edited);
  const before = new Set((active ? pick(active).candidates : []).map((c) => c.code));
  const after = new Set(next.candidates.map((c) => c.code));
  return {
    metricDate,
    universeCount: next.universe,
    candidates: next.candidates,
    entered: [...after].filter((c) => !before.has(c)),
    left: [...before].filter((c) => !after.has(c)),
  };
}

/** 次の版番号で、無効の新しい版を作る。 */
export async function saveVersion(
  supabase: SupabaseClient,
  strategy: Strategy,
  params: ScreeningParams,
  note: string,
): Promise<number> {
  const latest = await supabase
    .from("screening_conditions")
    .select("version")
    .eq("strategy", strategy)
    .order("version", { ascending: false })
    .limit(1);
  if (latest.error) fail("版番号を読めませんでした", latest.error);
  const version = Number((latest.data?.[0] as { version: number } | undefined)?.version ?? 0) + 1;
  const { error } = await supabase.from("screening_conditions").insert({
    strategy,
    version,
    params,
    is_active: false,
    note: note.trim() === "" ? null : note.trim(),
  });
  if (error) fail("版を保存できませんでした", error);
  return version;
}

/** 有効な版は 1 つだけ（部分ユニーク索引）なので、他を無効にしてから選んだ版を有効にする。 */
export async function activateVersion(
  supabase: SupabaseClient,
  strategy: Strategy,
  id: string,
): Promise<void> {
  const target = await supabase
    .from("screening_conditions")
    .select("id")
    .eq("strategy", strategy)
    .eq("id", id);
  if (target.error) fail("版を読めませんでした", target.error);
  if (!target.data?.length) throw new Error("有効にする版が見つかりません");
  const off = await supabase
    .from("screening_conditions")
    .update({ is_active: false })
    .eq("strategy", strategy)
    .neq("id", id);
  if (off.error) fail("他の版を無効にできませんでした", off.error);
  const on = await supabase
    .from("screening_conditions")
    .update({ is_active: true })
    .eq("strategy", strategy)
    .eq("id", id);
  if (on.error) fail("版を有効にできませんでした", on.error);
}
