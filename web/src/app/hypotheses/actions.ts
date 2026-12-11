"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { updateHypothesisStatus } from "@/lib/hypotheses/detail";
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

/** 仮説の状態を更新して、詳細と一覧を読み直す。 */
export async function updateStatus(
  _prev: HypothesisFormState,
  formData: FormData,
): Promise<HypothesisFormState> {
  const id = formData.get("id");
  const supabase = await createClient();
  const r = await updateHypothesisStatus(supabase, id, formData.get("status"));
  if (!r.ok) return { error: r.error };
  revalidatePath(`/hypotheses/${id}`);
  revalidatePath("/hypotheses");
  return { error: null };
}
