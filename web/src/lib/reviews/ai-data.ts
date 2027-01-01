// 振り返り用の文章に使うデータの読み込みと、貼り戻した回答の保存。
import type { SupabaseClient } from "@supabase/supabase-js";
import { type HoldingRow, loadHome, loadHypothesisPlan } from "../home/load";
import { loadHypothesisChecks } from "../hypotheses/checks";
import { loadHypothesis } from "../hypotheses/detail";
import { loadHypotheses } from "../hypotheses/load";
import { loadPriceChange } from "../hypotheses/price";
import { addDays, loadPlanSteps } from "../plan/draft";
import type { ReviewTarget } from "./ai-prompt";
import type { ReviewRow } from "./store";
import { validateAiResult } from "./validate";

/** はじめての振り返りで、さかのぼる日数 */
const FIRST_DAYS = 7;

/** 今日の日付（日本時間、YYYY-MM-DD）。 */
export function todayJst(now: Date = new Date()): string {
  return now.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
}

/** 振り返る期間。前回 AI に頼んだ振り返りの終わりから今日まで。 */
export function reviewPeriod(reviews: ReviewRow[], today: string): { start: string; end: string } {
  const last = reviews
    .filter((r) => r.aiResult && r.periodEnd <= today)
    .map((r) => r.periodEnd)
    .sort()
    .at(-1);
  return { start: last ?? addDays(today, -FIRST_DAYS), end: today };
}

/** 仮説を立てた日より後の、株式分割・併合の係数の積。 */
async function loadSplitFactor(supabase: SupabaseClient, code: string, after: string, today: string) {
  const res = await supabase
    .from("stock_splits")
    .select("factor")
    .eq("code", code)
    .gt("ex_date", after)
    .lte("ex_date", today);
  if (res.error) throw new Error(`株式分割を読めませんでした: ${res.error.message}`);
  return ((res.data ?? []) as { factor: unknown }[]).reduce((f, r) => f * (Number(r.factor) || 1), 1);
}

/** 検証中の仮説と、仮説の無い保有を読む。 */
export async function loadReviewTargets(
  supabase: SupabaseClient,
  today: string,
): Promise<{ targets: ReviewTarget[]; otherHoldings: HoldingRow[] }> {
  const [hypotheses, home] = await Promise.all([loadHypotheses(supabase), loadHome(supabase)]);
  const open = hypotheses.filter((h) => h.status === "open");
  const targets = await Promise.all(
    open.map(async ({ id, code, createdDate }): Promise<ReviewTarget | null> => {
      const [hypothesis, price, splitFactor, checks, plan, steps] = await Promise.all([
        loadHypothesis(supabase, id),
        loadPriceChange(supabase, code, createdDate),
        loadSplitFactor(supabase, code, createdDate, today),
        loadHypothesisChecks(supabase, id),
        loadHypothesisPlan(supabase, id),
        loadPlanSteps(supabase, id),
      ]);
      return hypothesis && { hypothesis, price, splitFactor, checks, plan, steps };
    }),
  );
  const ids = new Set(open.map((h) => h.id));
  return {
    targets: targets.filter((t) => t !== null),
    otherHoldings: home.holdings.filter((h) => !h.hypothesis || !ids.has(h.hypothesis.id)),
  };
}

/** 貼り戻した回答を、今日までの振り返りとして保存する。期間は保存するときに決め直す。 */
export async function saveAiReview(
  supabase: SupabaseClient,
  reviews: ReviewRow[],
  today: string,
  answer: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = validateAiResult(answer);
  if (!v.ok) return v;
  const { start, end } = reviewPeriod(reviews, today);
  const { error } = await supabase
    .from("reviews")
    .insert({ period_start: start, period_end: end, body: null, ai_result: v.value });
  return error ? { ok: false, error: "保存できませんでした。時間をおいてもう一度試してください" } : { ok: true };
}
