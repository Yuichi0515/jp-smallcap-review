"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadMergedVersions, validateMergedForm } from "@/lib/tuning/merged";
import { activateVersion, saveVersion } from "@/lib/tuning/store";
import type { RawForm } from "@/lib/tuning/validate";
import type { TuningFormState } from "../actions";

function toRaw(formData: FormData): RawForm {
  const raw: RawForm = {};
  for (const key of new Set(formData.keys())) {
    const all = formData.getAll(key).filter((v): v is string => typeof v === "string");
    raw[key] = key === "universe.markets" ? all : all[0];
  }
  return raw;
}

/**
 * 合流戦略の条件を検証し、新しい版として保存して、その版の画面へ移る。
 * 元の版の params は DB から読み直す。版が 1 つも無いときは初期値を元にして v1 を作る。
 */
export async function saveMergedTuning(
  _prev: TuningFormState,
  formData: FormData,
): Promise<TuningFormState> {
  const supabase = await createClient();
  const versions = await loadMergedVersions(supabase);
  const baseId = String(formData.get("base_id") ?? "");
  let base = null;
  if (versions.length > 0 || baseId !== "") {
    const found = versions.find((v) => v.id === baseId);
    if (!found) return { errors: {}, message: "元の版が見つかりません" };
    base = found.params;
  }
  const result = validateMergedForm(toRaw(formData), base);
  if (!result.ok) return { errors: result.errors, message: "入力を確かめてください" };
  const saved = await saveVersion(supabase, "merged", result.params, String(formData.get("note") ?? ""));
  if (!saved.ok) return { errors: {}, message: saved.error };
  revalidatePath("/tuning/merged");
  redirect(`/tuning/merged?version=${saved.version}`);
}

/** 選んだ版を有効にして、一覧を読み直す。 */
export async function activateMergedTuning(
  _prev: TuningFormState,
  formData: FormData,
): Promise<TuningFormState> {
  const supabase = await createClient();
  const r = await activateVersion(supabase, "merged", formData.get("id"));
  if (!r.ok) return { errors: {}, message: r.error };
  revalidatePath("/tuning/merged");
  return { errors: {}, message: null };
}
