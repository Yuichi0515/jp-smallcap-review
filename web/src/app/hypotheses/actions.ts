"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { loadReportDraft, validateConditions } from "@/lib/hypotheses/conditions";
import { loadHypothesis, updateHypothesisStatus } from "@/lib/hypotheses/detail";
import { saveGrowthCheck } from "@/lib/hypotheses/growth";
import { saveBuyPlan, updatePlanStep } from "@/lib/plan/draft";
import { savePlan } from "@/lib/plan/store";
import { validateHypothesisInput } from "@/lib/hypotheses/validate";
import { toJstDate } from "@/lib/stocks/holders";
import { createClient } from "@/lib/supabase/server";

export type HypothesisFormState = { error: string | null };

/**
 * 仮説を保存して詳細へ進む。user_id は DB の既定値（auth.uid()）が入る。
 * 分析レポートから作ったときは、AI の元の案をレポートから読み直して残し、レポートとひも付ける。
 */
export async function createHypothesis(
  _prev: HypothesisFormState,
  formData: FormData,
): Promise<HypothesisFormState> {
  const v = validateHypothesisInput({ code: formData.get("code"), body: formData.get("body") });
  if (!v.ok) return { error: v.error };
  const c = validateConditions((name) => formData.get(name), toJstDate(new Date().toISOString()));
  if (!c.ok) return { error: c.error };
  const supabase = await createClient();
  const report = await loadReportDraft(supabase, formData.get("report"), v.value.code);
  // 2 回送られても、同じレポートから仮説を 2 つ作らない
  if (report?.hypothesisId) redirect(`/hypotheses/${report.hypothesisId}`);
  const { data, error } = await supabase
    .from("hypotheses")
    .insert({ ...v.value, ...c.value, ai_draft: report?.draft ?? null })
    .select("id");
  const id = (data as { id: string }[] | null)?.[0]?.id;
  if (error || !id) return { error: "保存できませんでした。時間をおいてもう一度試してください" };
  if (report) {
    // ひも付けに失敗しても仮説は保存済みなので、詳細へ進む
    await supabase.from("analysis_reports").update({ hypothesis_id: id }).eq("id", report.reportId);
    revalidatePath(`/stocks/${encodeURIComponent(v.value.code)}`);
  }
  redirect(`/hypotheses/${id}`);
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

/** 分析の回答から作った、段階に分けた購入計画を保存する。 */
export async function saveBuyPlanAction(
  _prev: HypothesisFormState,
  formData: FormData,
): Promise<HypothesisFormState> {
  const id = formData.get("id");
  const supabase = await createClient();
  const h = typeof id === "string" ? await loadHypothesis(supabase, id) : null;
  if (!h) return { error: "仮説が見つかりません" };
  let draft: unknown = null;
  try {
    draft = JSON.parse(String(formData.get("plan")));
  } catch {
    // 読めなければ null のまま渡し、保存の側でエラーにする
  }
  const today = toJstDate(new Date().toISOString());
  const r = await saveBuyPlan(supabase, { hypothesisId: h.id, code: h.code, draft, today });
  if (!r.ok) return { error: r.error };
  revalidatePath(`/hypotheses/${h.id}`);
  return { error: null };
}

/** 段階を「買った」か「取りやめ」にする。 */
export async function updatePlanStepAction(
  _prev: HypothesisFormState,
  formData: FormData,
): Promise<HypothesisFormState> {
  const supabase = await createClient();
  const r = await updatePlanStep(supabase, formData.get("step"), formData.get("status"));
  if (!r.ok) return { error: r.error };
  revalidatePath(`/hypotheses/${formData.get("id")}`);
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
