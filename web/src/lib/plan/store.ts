import type { SupabaseClient } from "@supabase/supabase-js";
import { calcPlan, type Holding, PLAN_DEFAULTS } from "./calc";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 平均出来高を出す日数 */
export const VOLUME_DAYS = 20;

/**
 * 保有（plans.status = 'holding'）を読む。
 * trades は範囲外のため、金額は plans.budget_jpy（取得単価 × 株数）を使う。
 * calcPlan は avg_cost × qty で金額を出すので、qty = 1・avg_cost = budget_jpy として渡す。
 */
export async function loadHoldings(supabase: SupabaseClient): Promise<Holding[]> {
  const res = await supabase.from("plans").select("code, budget_jpy").eq("status", "holding");
  if (res.error) throw new Error(`保有を読めませんでした: ${res.error.message}`);
  const rows = (res.data ?? []) as { code: string; budget_jpy: number | string | null }[];
  return rows.map((r) => {
    const yen = Number(r.budget_jpy);
    return { code: r.code, qty: 1, avg_cost: Number.isFinite(yen) && yen > 0 ? yen : 0 };
  });
}

/** 直近 20 日の平均出来高。日足が無ければ null。 */
export async function loadAvgVolume(
  supabase: SupabaseClient,
  code: string,
): Promise<number | null> {
  const res = await supabase
    .from("adjusted_prices")
    .select("volume")
    .eq("code", code)
    .order("trade_date", { ascending: false })
    .limit(VOLUME_DAYS);
  if (res.error) throw new Error(`出来高を読めませんでした: ${res.error.message}`);
  const vols = ((res.data ?? []) as { volume: number | string | null }[])
    .map((r) => (r.volume === null ? Number.NaN : Number(r.volume)))
    .filter((v) => Number.isFinite(v) && v >= 0);
  if (vols.length === 0) return null;
  return vols.reduce((a, b) => a + b, 0) / vols.length;
}

/** 入力を正の数にする。空は null、数でない・0 以下は NaN。 */
function parsePrice(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : Number.NaN;
}

export type SavePlanResult = { ok: true } | { ok: false; error: string };

/** 売買計画を計算して plans に status = 'planned' で保存する。 */
export async function savePlan(
  supabase: SupabaseClient,
  input: { hypothesisId: unknown; code: unknown; entry: unknown; target: unknown },
): Promise<SavePlanResult> {
  const { hypothesisId, code } = input;
  if (typeof hypothesisId !== "string" || !UUID_RE.test(hypothesisId)) {
    return { ok: false, error: "仮説が見つかりません" };
  }
  if (typeof code !== "string" || code === "") {
    return { ok: false, error: "銘柄が正しくありません" };
  }
  const entry = parsePrice(input.entry);
  if (entry === null || Number.isNaN(entry)) {
    return { ok: false, error: "想定エントリー価格は 0 より大きい数で入力してください" };
  }
  const target = parsePrice(input.target);
  if (target !== null && Number.isNaN(target)) {
    return { ok: false, error: "目標価格は 0 より大きい数で入力してください" };
  }

  const holdings = await loadHoldings(supabase);
  const plan = calcPlan({ entry, holdings, avgVol: null, target });
  if (!plan.canAdd) {
    return { ok: false, error: "同時保有の上限です。先に手仕舞う銘柄を選んでください" };
  }
  if (plan.qty <= 0) {
    return { ok: false, error: "予算内で買える株数がありません" };
  }

  const { error } = await supabase.from("plans").insert({
    hypothesis_id: hypothesisId,
    code,
    entry_price: entry,
    stop_loss_pct: PLAN_DEFAULTS.stopLossPct * 100,
    target_price: target,
    budget_jpy: plan.amount,
    status: "planned",
  });
  if (error) return { ok: false, error: "保存できませんでした。時間をおいてもう一度試してください" };
  return { ok: true };
}
