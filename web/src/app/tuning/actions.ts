"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requestBacktest } from "@/lib/backtest/request";
import { parseStrategy } from "@/lib/candidates/load";
import { createClient } from "@/lib/supabase/server";
import { loadConditionVersions } from "@/lib/tuning/data";
import { activateVersion, saveVersion } from "@/lib/tuning/store";
import { validateForm, type RawForm } from "@/lib/tuning/validate";

export type TuningFormState = { errors: Record<string, string>; message: string | null };

function toRaw(formData: FormData): RawForm {
  const raw: RawForm = {};
  for (const key of new Set(formData.keys())) {
    const all = formData.getAll(key).filter((v): v is string => typeof v === "string");
    raw[key] = key === "universe.markets" ? all : all[0];
  }
  return raw;
}

/** フォームを検証し、新しい版として保存して、その版の画面へ移る。元の版の params は DB から読み直す。 */
export async function saveTuning(
  _prev: TuningFormState,
  formData: FormData,
): Promise<TuningFormState> {
  const strategy = parseStrategy(String(formData.get("strategy") ?? ""));
  const supabase = await createClient();
  const versions = await loadConditionVersions(supabase, strategy);
  const base = versions.find((v) => v.id === formData.get("base_id"));
  if (!base) return { errors: {}, message: "元の版が見つかりません" };
  const result = validateForm(strategy, toRaw(formData), base.params);
  if (!result.ok) return { errors: result.errors, message: "入力を確かめてください" };
  const saved = await saveVersion(supabase, strategy, result.params, String(formData.get("note") ?? ""));
  if (!saved.ok) return { errors: {}, message: saved.error };
  revalidatePath("/tuning");
  redirect(`/tuning?strategy=${strategy}&version=${saved.version}`);
}

/** 選んだ版を写して、過去検証を依頼する。入力の検証は requestBacktest が行う。 */
export async function runBacktest(
  _prev: TuningFormState,
  formData: FormData,
): Promise<TuningFormState> {
  const str = (k: string) => String(formData.get(k) ?? "");
  const supabase = await createClient();
  const r = await requestBacktest(supabase, {
    conditionId: str("condition_id"),
    trainFrom: str("train_from"),
    trainTo: str("train_to"),
    testFrom: str("test_from"),
    testTo: str("test_to"),
  });
  if (!r.ok) return { errors: {}, message: r.error };
  revalidatePath("/tuning");
  revalidatePath("/tuning/merged");
  return { errors: {}, message: "過去検証を依頼しました" };
}

/** 選んだ版を有効にして、一覧を読み直す。 */
export async function activateTuning(
  _prev: TuningFormState,
  formData: FormData,
): Promise<TuningFormState> {
  const strategy = parseStrategy(String(formData.get("strategy") ?? ""));
  const supabase = await createClient();
  const r = await activateVersion(supabase, strategy, formData.get("id"));
  if (!r.ok) return { errors: {}, message: r.error };
  revalidatePath("/tuning");
  return { errors: {}, message: null };
}
