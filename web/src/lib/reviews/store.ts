import type { SupabaseClient } from "@supabase/supabase-js";
import { validateAiResult, validateReviewInput } from "./validate";

export type ReviewRow = {
  id: string;
  periodStart: string;
  periodEnd: string;
  body: string | null;
  aiResult: string | null;
};

type Raw = {
  id: string;
  period_start: string;
  period_end: string;
  body: string | null;
  ai_result: string | null;
};

const SAVE_ERROR = "保存できませんでした。時間をおいてもう一度試してください";

/** ログイン中のユーザーの振り返りを新しい順に読む（RLS で自分の分だけ返る）。 */
export async function loadReviews(supabase: SupabaseClient): Promise<ReviewRow[]> {
  const res = await supabase
    .from("reviews")
    .select("id, period_start, period_end, body, ai_result")
    .order("period_start", { ascending: false })
    .order("created_at", { ascending: false });
  if (res.error) throw new Error(`振り返りを読めませんでした: ${res.error.message}`);
  return ((res.data ?? []) as unknown as Raw[]).map((r) => ({
    id: r.id,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    body: r.body,
    aiResult: r.ai_result,
  }));
}

/** 振り返りを保存する。user_id は DB の既定値（auth.uid()）が入る。 */
export async function saveReview(
  supabase: SupabaseClient,
  input: { periodStart: unknown; periodEnd: unknown; body: unknown },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = validateReviewInput(input);
  if (!v.ok) return v;
  const { error } = await supabase.from("reviews").insert({
    period_start: v.value.periodStart,
    period_end: v.value.periodEnd,
    body: v.value.body,
  });
  return error ? { ok: false, error: SAVE_ERROR } : { ok: true };
}

/** 貼り戻した分析結果を ai_result に保存する。 */
export async function saveAiResult(
  supabase: SupabaseClient,
  id: unknown,
  text: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof id !== "string" || !id) return { ok: false, error: "振り返りが見つかりません" };
  const v = validateAiResult(text);
  if (!v.ok) return v;
  const { data, error } = await supabase
    .from("reviews")
    .update({ ai_result: v.value })
    .eq("id", id)
    .select("id");
  if (error) return { ok: false, error: SAVE_ERROR };
  if (!data || data.length === 0) return { ok: false, error: "振り返りが見つかりません" };
  return { ok: true };
}
