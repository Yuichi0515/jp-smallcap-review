"use server";

import { redirect } from "next/navigation";
import { validateHypothesisInput } from "@/lib/hypotheses/validate";
import { createClient } from "@/lib/supabase/server";

export type HypothesisFormState = { error: string | null };

/** 仮説を保存して一覧へ戻る。user_id は DB の既定値（auth.uid()）が入る。 */
export async function createHypothesis(
  _prev: HypothesisFormState,
  formData: FormData,
): Promise<HypothesisFormState> {
  const v = validateHypothesisInput({ code: formData.get("code"), body: formData.get("body") });
  if (!v.ok) return { error: v.error };
  const supabase = await createClient();
  const { error } = await supabase.from("hypotheses").insert(v.value);
  if (error) return { error: "保存できませんでした。時間をおいてもう一度試してください" };
  redirect("/hypotheses");
}
