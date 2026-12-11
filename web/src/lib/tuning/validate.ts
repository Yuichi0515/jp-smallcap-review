import { DEFAULT_PARAMS, type ScreeningParams } from "@/lib/screening/rules";
import type { Strategy } from "@/lib/candidates/load";

export type ValidationResult =
  | { ok: true; params: ScreeningParams }
  | { ok: false; errors: Record<string, string> };

/** フォームの生の入力。キーは `universe.min_close` のように「区分.名前」。 */
export type RawForm = Record<string, string | string[] | undefined>;

const MARKETS = DEFAULT_PARAMS.universe.markets;

type NumSpec = { min: number; max: number; integer?: boolean };

/** 検証の範囲。画面の入力欄の min/max にも使う。 */
export const NUM_SPECS: Record<string, NumSpec> = {
  "universe.max_market_cap": { min: 1, max: 1e14 },
  "universe.min_close": { min: 0, max: 1e6 },
  "universe.min_avg_turnover_20d": { min: 0, max: 1e12 },
  "universe.min_price_days": { min: 0, max: 5000, integer: true },
  "kiyohara.min_net_cash_ratio": { min: -10, max: 10 },
  "kiyohara.top_n": { min: 1, max: 100, integer: true },
  "endo.min_sales_growth": { min: -1, max: 100 },
  "endo.min_op_growth": { min: -1, max: 100 },
  "endo.top_n": { min: 1, max: 100, integer: true },
};

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/** 数値の入力を検証する。空欄、数値でない、範囲外、整数でないものはエラーの文を返す。 */
export function parseNumber(raw: string, spec: NumSpec): { value: number } | { error: string } {
  const text = raw.trim();
  if (text === "") return { error: "入力してください" };
  const value = Number(text);
  if (!Number.isFinite(value)) return { error: "数値で入力してください" };
  if (spec.integer && !Number.isInteger(value)) return { error: "整数で入力してください" };
  if (value < spec.min || value > spec.max) {
    return { error: `${spec.min} 以上 ${spec.max} 以下で入力してください` };
  }
  return { value };
}

/**
 * 条件のフォームを検証し、`base`（元の版の params）の上に値を重ねた条件セットを返す。
 * フォームに無い項目（weights など）は base のまま。DB には触らない。
 */
export function validateForm(
  strategy: Strategy,
  form: RawForm,
  base: ScreeningParams,
): ValidationResult {
  const errors: Record<string, string> = {};
  const params = structuredClone(base);
  const sections = ["universe", strategy] as const;

  for (const [key, spec] of Object.entries(NUM_SPECS)) {
    const [section, name] = key.split(".");
    if (!(sections as readonly string[]).includes(section)) continue;
    const r = parseNumber(first(form[key]), spec);
    if ("error" in r) errors[key] = r.error;
    else (params[section as keyof ScreeningParams] as Record<string, unknown>)[name] = r.value;
  }

  const raw = form["universe.markets"];
  const markets = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((m) => MARKETS.includes(m));
  if (markets.length === 0) errors["universe.markets"] = "市場を 1 つ以上選んでください";
  else params.universe.markets = MARKETS.filter((m) => markets.includes(m));

  if (strategy === "endo") params.endo.exclude_overheated = first(form["endo.exclude_overheated"]) === "on";

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, params };
}
