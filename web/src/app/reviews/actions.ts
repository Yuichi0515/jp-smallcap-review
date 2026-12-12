"use server";

import { revalidatePath } from "next/cache";
import { saveAiResult, saveReview } from "@/lib/reviews/store";
import { createClient } from "@/lib/supabase/server";

export type ReviewFormState = { error: string | null };

/** 週次の振り返りを保存する。 */
export async function createReview(
  _prev: ReviewFormState,
  formData: FormData,
): Promise<ReviewFormState> {
  const supabase = await createClient();
  const r = await saveReview(supabase, {
    periodStart: formData.get("periodStart"),
    periodEnd: formData.get("periodEnd"),
    body: formData.get("body"),
  });
  if (!r.ok) return { error: r.error };
  revalidatePath("/reviews");
  return { error: null };
}

/** 貼り戻した AI の分析結果を保存する。 */
export async function saveAiResultAction(
  _prev: ReviewFormState,
  formData: FormData,
): Promise<ReviewFormState> {
  const supabase = await createClient();
  const r = await saveAiResult(supabase, formData.get("id"), formData.get("aiResult"));
  if (!r.ok) return { error: r.error };
  revalidatePath("/reviews");
  return { error: null };
}
