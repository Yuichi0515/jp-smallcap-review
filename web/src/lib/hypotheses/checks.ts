import type { SupabaseClient } from "@supabase/supabase-js";

export type Verdict = "on_track" | "warning";

export const VERDICT_LABELS: Record<Verdict, string> = {
  on_track: "順調",
  warning: "要注意",
};

export type HypothesisCheck = {
  id: string;
  disclosedDate: string;
  verdict: Verdict;
  reasons: string[];
  opGrowth: number | null;
  salesGrowth: number | null;
  forecastOpBefore: number | null;
  forecastOpNow: number | null;
  priceStart: number | null;
  priceNow: number | null;
};

type RawCheck = {
  id: string;
  disclosed_date: string;
  verdict: string;
  reasons: unknown;
  op_growth: number | string | null;
  sales_growth: number | string | null;
  forecast_op_before: number | string | null;
  forecast_op_now: number | string | null;
  price_start: number | string | null;
  price_now: number | string | null;
};

const DASH = "—";

function num(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 伸び（0.05 など）を % で小数 1 桁にする。0.05 →「+5.0%」、-0.125 →「-12.5%」。null は「—」。 */
export function formatPercent(ratio: number | null): string {
  if (ratio === null) return DASH;
  const p = (Math.round(ratio * 1000) / 10).toFixed(1);
  return ratio > 0 && Number(p) > 0 ? `+${p}%` : `${p}%`;
}

/** 円の金額を億円で小数 1 桁にする。null は「—」。 */
export function formatOku(yen: number | null): string {
  if (yen === null) return DASH;
  return `${(yen / 1e8).toFixed(1)}億円`;
}

/** 株価を円で 3 桁区切りにする。null は「—」。 */
export function formatYen(price: number | null): string {
  if (price === null) return DASH;
  return `${Math.round(price).toLocaleString("en-US")}円`;
}

/** 仮説の決算後の検証を、開示日の新しい順に読む。RLS で自分の分だけ。読めなければエラー。 */
export async function loadHypothesisChecks(
  supabase: SupabaseClient,
  hypothesisId: string,
): Promise<HypothesisCheck[]> {
  const res = await supabase
    .from("hypothesis_checks")
    .select(
      "id, disclosed_date, verdict, reasons, op_growth, sales_growth, forecast_op_before, forecast_op_now, price_start, price_now",
    )
    .eq("hypothesis_id", hypothesisId)
    .order("disclosed_date", { ascending: false });
  if (res.error) throw new Error(`決算後の検証を読めませんでした: ${res.error.message}`);
  const rows = (res.data ?? []) as unknown as RawCheck[];
  return rows.flatMap((r) => {
    if (r.verdict !== "on_track" && r.verdict !== "warning") return [];
    return [
      {
        id: r.id,
        disclosedDate: r.disclosed_date,
        verdict: r.verdict,
        reasons: Array.isArray(r.reasons) ? r.reasons.filter((x) => typeof x === "string") : [],
        opGrowth: num(r.op_growth),
        salesGrowth: num(r.sales_growth),
        forecastOpBefore: num(r.forecast_op_before),
        forecastOpNow: num(r.forecast_op_now),
        priceStart: num(r.price_start),
        priceNow: num(r.price_now),
      },
    ];
  });
}
