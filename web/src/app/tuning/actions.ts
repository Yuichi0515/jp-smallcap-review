"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseStrategy } from "@/lib/candidates/load";
import { mergeParams } from "@/lib/screening/rules";
import { createClient } from "@/lib/supabase/server";
import {
  activateVersion,
  buildPreview,
  listVersions,
  loadPreviewRows,
  saveVersion,
  type Preview,
} from "@/lib/tuning/data";
import { validateForm, type RawForm } from "@/lib/tuning/validate";

export type TuningState = {
  errors: Record<string, string>;
  message: string | null;
  preview: Preview | null;
};

function toRaw(formData: FormData): RawForm {
  const raw: RawForm = {};
  for (const key of new Set(formData.keys())) {
    const all = formData.getAll(key).filter((v): v is string => typeof v === "string");
    raw[key] = key === "universe.markets" ? all : all[0];
  }
  return raw;
}

/** フォームを検証し、元の版の params に重ねた条件セットを返す。 */
async function parse(formData: FormData) {
  const strategy = parseStrategy(String(formData.get("strategy") ?? ""));
  const supabase = await createClient();
  const versions = await listVersions(supabase, strategy);
  const base = versions.find((v) => v.id === formData.get("base_id"));
  const result = validateForm(strategy, toRaw(formData), mergeParams(base?.params));
  return { strategy, supabase, versions, result };
}

export async function previewAction(_prev: TuningState, formData: FormData): Promise<TuningState> {
  const { strategy, supabase, versions, result } = await parse(formData);
  if (!result.ok) return { errors: result.errors, message: "入力を確かめてください", preview: null };
  const active = versions.find((v) => v.isActive) ?? null;
  const universes = [result.params.universe, mergeParams(active?.params).universe];
  const { metricDate, rows } = await loadPreviewRows(supabase, universes);
  if (!metricDate) return { errors: {}, message: "指標がまだありません", preview: null };
  const preview = buildPreview(metricDate, rows, strategy, result.params, active?.params ?? null);
  return { errors: {}, message: null, preview };
}

export async function saveAction(_prev: TuningState, formData: FormData): Promise<TuningState> {
  const { strategy, supabase, result } = await parse(formData);
  if (!result.ok) return { errors: result.errors, message: "入力を確かめてください", preview: null };
  await saveVersion(supabase, strategy, result.params, String(formData.get("note") ?? ""));
  revalidatePath("/tuning");
  redirect(`/tuning?strategy=${strategy}`);
}

export async function activateAction(formData: FormData): Promise<void> {
  const strategy = parseStrategy(String(formData.get("strategy") ?? ""));
  const supabase = await createClient();
  await activateVersion(supabase, strategy, String(formData.get("id") ?? ""));
  revalidatePath("/tuning");
}
