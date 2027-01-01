// 合流の候補に出ていない会社（自分で追加した会社など）の、将来性の項目を調べる。
import type { SupabaseClient } from "@supabase/supabase-js";
import { type FutureReason, futureReasons, mergeMergedParams, type PartialMergedParams } from "../screening/merged";

const DAYS_PER_YEAR = 365.25;
type Row = Record<string, unknown>;

const num = (v: unknown): number | null =>
  v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);

/** 上場日から date までの年数。上場日が無いか、date より後なら null。 */
function yearsSince(listedOn: unknown, date: string): number | null {
  if (typeof listedOn !== "string") return null;
  const days = (Date.parse(date) - Date.parse(listedOn.slice(0, 10))) / 86_400_000;
  return days >= 0 ? days / DAYS_PER_YEAR : null;
}

/** 最新の指標の日を基準に、有効な条件で将来性の 5 項目を判定する。指標が無ければ null。 */
export async function loadFutureReasons(supabase: SupabaseClient, code: string): Promise<FutureReason[] | null> {
  const latest = (table: string, cols: string, by: string) =>
    supabase.from(table).select(cols).eq("code", code).order(by, { ascending: false });
  const [metrics, edinet, profiles, condition] = await Promise.all([
    latest("metrics_daily", "metric_date, ma_gap_25d, position_52w", "metric_date").limit(1),
    latest("metrics_edinet_daily", "owner_ratio", "metric_date").limit(1),
    latest("company_profiles", "listed_on, founder_active, average_age", "period_end"),
    supabase.from("screening_conditions").select("params").eq("strategy", "merged").eq("is_active", true).limit(1),
  ]);
  const error = [metrics, edinet, profiles, condition].find((r) => r.error)?.error;
  if (error) throw new Error(`将来性の項目を読めませんでした: ${error.message}`);
  const rows = (r: { data: unknown }) => (r.data ?? []) as Row[];
  const m = rows(metrics)[0];
  if (!m) return null;
  const profile = rows(profiles)[0];
  // 上場日は変わらないので、値のある最新の書類のものを使う
  const listedOn = rows(profiles).find((p) => p.listed_on)?.listed_on;
  const founder = profile?.founder_active;
  const params = mergeMergedParams((rows(condition)[0]?.params ?? null) as PartialMergedParams | null);
  return futureReasons(
    {
      code,
      ma_gap_25d: num(m.ma_gap_25d),
      position_52w: num(m.position_52w),
      listed_years: yearsSince(listedOn, String(m.metric_date)),
      founder_active: typeof founder === "boolean" ? founder : null,
      owner_ratio: num(rows(edinet)[0]?.owner_ratio),
      average_age: num(profile?.average_age),
    },
    params.merged.future,
  );
}
