"use server";

import { revalidatePath } from "next/cache";
import { saveAiReview, todayJst } from "@/lib/reviews/ai-data";
import { readReviewAnswer } from "@/lib/reviews/ai-prompt";
import { loadReviews, saveAiResult, saveReview } from "@/lib/reviews/store";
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

export type AiReviewState = {
  /** 送信のたびに増やす。入力欄を作り直す合図 */
  seq: number;
  error: string | null;
  message: string | null;
  /** 保存できなかったときに、入力欄へ戻す文 */
  answer: string;
};

/** 振り返り用の文章への Claude の答えを、新しい振り返りとして保存する。 */
export async function saveAiReviewAction(prev: AiReviewState, formData: FormData): Promise<AiReviewState> {
  const raw = formData.get("answer");
  const answer = typeof raw === "string" ? raw : "";
  const supabase = await createClient();
  const r = await loadReviews(supabase)
    .then((reviews) => saveAiReview(supabase, reviews, todayJst(), answer))
    .catch(() => ({ ok: false as const, error: "保存できませんでした。時間をおいてもう一度試してください" }));
  const seq = prev.seq + 1;
  if (!r.ok) return { seq, error: r.error, message: null, answer };
  revalidatePath("/reviews");
  const message = readReviewAnswer(answer)
    ? "保存しました。下に会社ごとの結果を出しています"
    : "保存しました。会社ごとの結果は読み取れなかったので、全文だけを出しています";
  return { seq, error: null, message, answer: "" };
}
