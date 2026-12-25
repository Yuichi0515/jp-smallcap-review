"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { loadHypothesis, updateHypothesisStatus } from "@/lib/hypotheses/detail";
import { saveGrowthCheck } from "@/lib/hypotheses/growth";
import { savePlan } from "@/lib/plan/store";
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

/** 売買計画を計算して保存する。code は仮説から読み直し、フォームの値は信用しない。 */
export async function savePlanAction(
  _prev: HypothesisFormState,
  formData: FormData,
): Promise<HypothesisFormState> {
  const id = formData.get("id");
  const supabase = await createClient();
  const h = typeof id === "string" ? await loadHypothesis(supabase, id) : null;
  if (!h) return { error: "仮説が見つかりません" };
  const r = await savePlan(supabase, {
    hypothesisId: h.id,
    code: h.code,
    entry: formData.get("entry"),
    target: formData.get("target"),
  });
  if (!r.ok) return { error: r.error };
  revalidatePath(`/hypotheses/${h.id}`);
  return { error: null };
}

/** 将来性の確認（高学歴の新卒社員、商品）を保存して、詳細を読み直す。 */
export async function saveGrowthCheckAction(
  _prev: HypothesisFormState,
  formData: FormData,
): Promise<HypothesisFormState> {
  const id = formData.get("id");
  const supabase = await createClient();
  const r = await saveGrowthCheck(supabase, id, {
    graduates: formData.get("graduates"),
    product: formData.get("product"),
    note: formData.get("note"),
  });
  if (!r.ok) return { error: r.error };
  revalidatePath(`/hypotheses/${id}`);
  return { error: null };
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
