import type { SupabaseClient } from "@supabase/supabase-js";
import {
  mergeMergedParams,
  MODES,
  type MergedParams,
  type PartialMergedParams,
} from "@/lib/screening/merged";
import { DEFAULT_PARAMS } from "@/lib/screening/rules";
import type { ConditionVersion } from "./data";
import { parseNumber, type RawForm } from "./validate";

export type MergedValidationResult =
  | { ok: true; params: MergedParams }
  | { ok: false; errors: Record<string, string> };

/** 時価総額の上限の最大。指標が 300 億円未満の銘柄にしか無いため。 */
export const MAX_MARKET_CAP = 30_000_000_000;

const MARKETS = DEFAULT_PARAMS.universe.markets;

type NumSpec = { min: number; max: number; integer?: boolean };

const UNIVERSE_SPECS: Record<string, NumSpec> = {
  max_market_cap: { min: 1, max: 1e14 },
  min_close: { min: 0, max: 1e6 },
  min_avg_turnover_20d: { min: 0, max: 1e12 },
  min_price_days: { min: 0, max: 5000, integer: true },
};

const THRESHOLD_SPEC: NumSpec = { min: -10, max: 100 };
const POINTS_SPEC: NumSpec = { min: 0, max: 100 };
const WEIGHT_SPEC: NumSpec = { min: 0, max: 1000 };
const TOP_N_SPEC: NumSpec = { min: 1, max: 100, integer: true };

/** 将来性の項目のしきい値（points 以外）の範囲。 */
const FUTURE_SPECS: Record<string, NumSpec> = {
  max: { min: 0, max: 120 },
  min: { min: 0, max: 1 },
  min_position_52w: { min: 0, max: 1 },
};

const MODE_ERROR = "penalty（減点）、required（必須）、off（使わない）のどれかを選んでください";

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/**
 * 合流戦略の条件フォームを検証し、`base` の上に値を重ねた条件セットを返す。
 * フォームのキーは `universe.min_close`、`conditions.growth_rate.mode`、
 * `conditions.growth_rate.min`、`conditions.growth_rate.penalty`、
 * `future.listed_years.points`、`future.listed_years.max`、`weights.future_score`、`top_n` の形。
 * base にある項目だけを読む。DB には触らない。
 */
export function validateMergedForm(
  form: RawForm,
  base: PartialMergedParams | null,
): MergedValidationResult {
  const errors: Record<string, string> = {};
  const params = mergeMergedParams(base);
  const num = (key: string, spec: NumSpec): number | undefined => {
    const r = parseNumber(first(form[key]), spec);
    if ("error" in r) {
      errors[key] = r.error;
      return undefined;
    }
    return r.value;
  };

  for (const [name, spec] of Object.entries(UNIVERSE_SPECS)) {
    const key = `universe.${name}`;
    const v = num(key, spec);
    if (v === undefined) continue;
    if (name === "max_market_cap" && v > MAX_MARKET_CAP) {
      errors[key] = "300 億円以下で入力してください";
    } else {
      (params.universe as unknown as Record<string, unknown>)[name] = v;
    }
  }

  const rawMarkets = form["universe.markets"];
  const picked = (Array.isArray(rawMarkets) ? rawMarkets : rawMarkets ? [rawMarkets] : []).filter(
    (m) => MARKETS.includes(m),
  );
  if (picked.length === 0) errors["universe.markets"] = "市場を 1 つ以上選んでください";
  else params.universe.markets = MARKETS.filter((m) => picked.includes(m));

  for (const [name, cond] of Object.entries(params.merged.conditions)) {
    const modeKey = `conditions.${name}.mode`;
    const mode = first(form[modeKey]).trim();
    if ((MODES as readonly string[]).includes(mode)) cond.mode = mode as (typeof MODES)[number];
    else errors[modeKey] = MODE_ERROR;
    if (cond.min !== undefined) {
      const v = num(`conditions.${name}.min`, THRESHOLD_SPEC);
      if (v !== undefined) cond.min = v;
    }
    const pen = num(`conditions.${name}.penalty`, POINTS_SPEC);
    if (pen !== undefined) cond.penalty = pen;
  }

  for (const [name, item] of Object.entries(params.merged.future)) {
    const rec = item as Record<string, number | undefined>;
    const pts = num(`future.${name}.points`, POINTS_SPEC);
    if (pts !== undefined) item.points = pts;
    for (const [field, spec] of Object.entries(FUTURE_SPECS)) {
      if (rec[field] === undefined) continue;
      const v = num(`future.${name}.${field}`, spec);
      if (v !== undefined) rec[field] = v;
    }
  }

  let weightsOk = true;
  for (const name of Object.keys(params.merged.weights)) {
    const v = num(`weights.${name}`, WEIGHT_SPEC);
    if (v === undefined) weightsOk = false;
    else params.merged.weights[name] = v;
  }
  const total = Object.values(params.merged.weights).reduce((a, b) => a + b, 0);
  if (weightsOk && total === 0) errors["weights"] = "重みの合計は 0 より大きくしてください";

  const topN = num("top_n", TOP_N_SPEC);
  if (topN !== undefined) params.merged.top_n = topN;

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, params };
}

export type MergedVersion = Omit<ConditionVersion, "params"> & { params: MergedParams };

/** 合流戦略の条件の版を、版の新しい順に読む。params は初期値で補う。 */
export async function loadMergedVersions(supabase: SupabaseClient): Promise<MergedVersion[]> {
  const res = await supabase
    .from("screening_conditions")
    .select("id, version, params, is_active, note, created_at")
    .eq("strategy", "merged")
    .order("version", { ascending: false });
  if (res.error) throw new Error(`条件の版を読めませんでした: ${res.error.message}`);
  return ((res.data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    version: Number(r.version),
    params: mergeMergedParams(r.params as PartialMergedParams | null),
    isActive: r.is_active === true,
    note: (r.note as string | null) ?? null,
    createdAt: String(r.created_at),
  }));
}
