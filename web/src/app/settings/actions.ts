"use server";

import { revalidatePath } from "next/cache";
import { loadRules, saveRules } from "@/lib/settings/store";
import { validateSettings, type RawSettings } from "@/lib/settings/validate";
import { createClient } from "@/lib/supabase/server";

export type SettingsFormState = { errors: Record<string, string>; message: string | null };

/** 入力を検証し、6 種類すべてを notification_rules に保存する。 */
export async function saveSettings(
  _prev: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  const raw: RawSettings = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") raw[k] = v;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { errors: {}, message: "ログインし直してください" };
  const result = validateSettings(raw, await loadRules(supabase));
  if (!result.ok) return { errors: result.errors, message: "入力を確かめてください" };
  const saved = await saveRules(supabase, user.id, result.rules);
  if (!saved.ok) return { errors: {}, message: saved.error };
  revalidatePath("/settings");
  return { errors: {}, message: "保存しました" };
}
