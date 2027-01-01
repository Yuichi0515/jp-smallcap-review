import type { SupabaseClient } from "@supabase/supabase-js";
import { calcDistance, calcProfit, type Distance, PLAN_DEFAULTS, type Profit } from "@/lib/plan/calc";
import { loadHoldings } from "@/lib/plan/store";

export type HoldingRow = {
  code: string;
  /** 会社名。取れなければ null */
  name: string | null;
  /** 取得に使った額（円） */
  amount: number;
  /** 取得単価。計画に無ければ null */
  entry: number | null;
  /** 株数と、最新の終値で見た損益 */
  profit: Profit;
  /** 最新の終値。日足が無ければ null */
  close: number | null;
  /** 損切りライン。想定エントリー価格が無ければ null */
  stop: number | null;
  target: number | null;
  /** 終値と損切りラインが揃うときだけ入る */
  distance: Distance | null;
  /** 直近の終値。古い順 */
  history: number[];
  /** 計画にひも付く仮説。無ければ null */
  hypothesis: { id: string; body: string } | null;
};

/** ホームのグラフに出す営業日の数 */
const HISTORY_DAYS = 60;

export type HomeData = {
  capital: number;
  maxPositions: number;
  used: number;
  holdingCount: number;
  holdings: HoldingRow[];
  /** 今日（最新の run_date）。候補が無ければ null */
  runDate: string | null;
  candidateCount: number;
};

type RawPlan = {
  code: string;
  stocks?: { name: string | null } | { name: string | null }[] | null;
  entry_price: number | string | null;
  stop_loss_pct: number | string | null;
  target_price: number | string | null;
  hypothesis_id?: string | null;
  hypotheses?: { body: string } | { body: string }[] | null;
};

type RawPrice = { code: string; close: number | string | null };

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 損切りライン = 想定エントリー価格 × (1 - 損切り率 / 100)。prices は trade_date の降順。 */
export function buildHoldingRows(
  amounts: { code: string; amount: number }[],
  plans: RawPlan[],
  prices: RawPrice[],
): HoldingRow[] {
  const closesByCode = new Map<string, number[]>();
  for (const p of prices) {
    const c = num(p.close);
    if (c !== null && c > 0) closesByCode.set(p.code, [...(closesByCode.get(p.code) ?? []), c]);
  }
  const planByCode = new Map(plans.map((p) => [p.code, p]));
  return amounts.map(({ code, amount }) => {
    const plan = planByCode.get(code);
    const entry = num(plan?.entry_price);
    const pct = num(plan?.stop_loss_pct) ?? PLAN_DEFAULTS.stopLossPct * 100;
    const stop = entry !== null && entry > 0 ? entry * (1 - pct / 100) : null;
    const target = num(plan?.target_price);
    const closes = closesByCode.get(code) ?? [];
    const close = closes[0] ?? null;
    const distance = close !== null && stop !== null ? calcDistance({ close, stop, target }) : null;
    const stock = Array.isArray(plan?.stocks) ? plan.stocks[0] : plan?.stocks;
    const name = stock?.name ?? null;
    const hypo = Array.isArray(plan?.hypotheses) ? plan.hypotheses[0] : plan?.hypotheses;
    const hypothesis = plan?.hypothesis_id && hypo ? { id: plan.hypothesis_id, body: hypo.body } : null;
    const history = closes.slice(0, HISTORY_DAYS).reverse();
    const profit = calcProfit({ entry, amount, close });
    return { code, name, amount, entry, profit, close, stop, target, distance, history, hypothesis };
  });
}

/** 保有と、その損切りライン・現在値を読む。計画と日足は同時に読む。 */
async function loadHoldingPart(supabase: SupabaseClient) {
  const holdings = await loadHoldings(supabase);
  const codes = holdings.map((h) => h.code);
  let rows: HoldingRow[] = [];
  if (codes.length > 0) {
    const [plansRes, pricesRes] = await Promise.all([
      supabase
        .from("plans")
        .select("code, entry_price, stop_loss_pct, target_price, hypothesis_id, stocks(name), hypotheses(body)")
        .eq("status", "holding")
        .in("code", codes),
      supabase
        .from("adjusted_prices")
        .select("code, close")
        .in("code", codes)
        .order("trade_date", { ascending: false })
        .limit(codes.length * HISTORY_DAYS),
    ]);
    if (plansRes.error) throw new Error(`計画を読めませんでした: ${plansRes.error.message}`);
    if (pricesRes.error) throw new Error(`株価を読めませんでした: ${pricesRes.error.message}`);
    rows = buildHoldingRows(
      holdings.map((h) => ({ code: h.code, amount: h.avg_cost * h.qty })),
      (plansRes.data ?? []) as unknown as RawPlan[],
      (pricesRes.data ?? []) as unknown as RawPrice[],
    );
  }
  return { holdings, rows };
}

/** 1 銘柄の保有の様子を読む。持っていなければ null。 */
export async function loadHolding(supabase: SupabaseClient, code: string): Promise<HoldingRow | null> {
  return (await loadHoldingPart(supabase)).rows.find((r) => r.code === code) ?? null;
}

/** 仮説にひも付く、いちばん新しい計画（保有中があればそれを優先）を読む。無ければ null。 */
export async function loadHypothesisPlan(
  supabase: SupabaseClient,
  hypothesisId: string,
): Promise<{ row: HoldingRow; holding: boolean } | null> {
  const res = await supabase
    .from("plans")
    .select("code, entry_price, stop_loss_pct, target_price, budget_jpy, status")
    .eq("hypothesis_id", hypothesisId)
    .in("status", ["holding", "planned"])
    .order("created_at", { ascending: false });
  if (res.error) throw new Error(`計画を読めませんでした: ${res.error.message}`);
  const plans = (res.data ?? []) as unknown as (RawPlan & { budget_jpy: unknown; status: string })[];
  const plan = plans.find((p) => p.status === "holding") ?? plans[0];
  if (!plan) return null;
  const prices = await supabase
    .from("adjusted_prices")
    .select("code, close")
    .eq("code", plan.code)
    .order("trade_date", { ascending: false })
    .limit(HISTORY_DAYS);
  if (prices.error) throw new Error(`株価を読めませんでした: ${prices.error.message}`);
  const amounts = [{ code: plan.code, amount: num(plan.budget_jpy) ?? 0 }];
  const [row] = buildHoldingRows(amounts, [plan], (prices.data ?? []) as unknown as RawPrice[]);
  return { row, holding: plan.status === "holding" };
}

/** 最新の実行日と、その日の候補数を読む。 */
async function loadCandidatePart(supabase: SupabaseClient) {
  const latest = await supabase
    .from("candidates")
    .select("run_date")
    .order("run_date", { ascending: false })
    .limit(1);
  if (latest.error) throw new Error(`候補の実行日を読めませんでした: ${latest.error.message}`);
  const runDate = (latest.data?.[0] as { run_date: string } | undefined)?.run_date ?? null;

  let candidateCount = 0;
  if (runDate) {
    const cnt = await supabase
      .from("candidates")
      .select("code")
      .eq("run_date", runDate);
    if (cnt.error) throw new Error(`候補の数を読めませんでした: ${cnt.error.message}`);
    // 同じ銘柄が複数の戦略に入っていても 1 件と数える。
    candidateCount = new Set(((cnt.data ?? []) as { code: string }[]).map((c) => c.code)).size;
  }
  return { runDate, candidateCount };
}

/** ホームに出す資金・保有・今日の候補数を読む。保有と候補は同時に読み始める。 */
export async function loadHome(supabase: SupabaseClient): Promise<HomeData> {
  const [{ holdings, rows }, { runDate, candidateCount }] = await Promise.all([
    loadHoldingPart(supabase),
    loadCandidatePart(supabase),
  ]);
  const used = holdings.reduce((s, h) => s + h.avg_cost * h.qty, 0);

  return {
    capital: PLAN_DEFAULTS.capital,
    maxPositions: PLAN_DEFAULTS.maxPositions,
    used,
    holdingCount: holdings.length,
    holdings: rows,
    runDate,
    candidateCount,
  };
}
