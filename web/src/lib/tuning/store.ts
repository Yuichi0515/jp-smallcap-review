import type { SupabaseClient } from "@supabase/supabase-js";
import type { Strategy } from "@/lib/candidates/load";
import type { MergedParams } from "@/lib/screening/merged";
import type { ScreeningParams } from "@/lib/screening/rules";

/** 条件の版を持つ戦略。清原流・遠藤流に合流戦略を足したもの。 */
export type StoreStrategy = Strategy | "merged";

export const NOTE_MAX = 200;

export type StoreResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RETRY = "。時間をおいてもう一度試してください";
const SAVE_ERROR = `保存できませんでした${RETRY}`;
const ACTIVATE_ERROR = `有効にできませんでした${RETRY}`;

/**
 * 検証済みの条件を、次の版番号で `is_active = false` の新しい行として保存する。
 * メモは前後の空白を除き、空なら null。user_id は DB の既定値（auth.uid()）が入る。
 */
export async function saveVersion(
  supabase: SupabaseClient,
  strategy: StoreStrategy,
  params: ScreeningParams | MergedParams,
  note: string,
): Promise<StoreResult<{ version: number }>> {
  const trimmed = note.trim();
  if (trimmed.length > NOTE_MAX) return { ok: false, error: `メモは ${NOTE_MAX} 字以内にしてください` };

  const latest = await supabase
    .from("screening_conditions")
    .select("version")
    .eq("strategy", strategy)
    .order("version", { ascending: false })
    .limit(1);
  if (latest.error) return { ok: false, error: SAVE_ERROR };
  const version = Number((latest.data?.[0] as { version: number } | undefined)?.version ?? 0) + 1;

  const { error } = await supabase.from("screening_conditions").insert({
    strategy,
    version,
    params,
    is_active: false,
    note: trimmed === "" ? null : trimmed,
  });
  if (error) return { ok: false, error: SAVE_ERROR };
  return { ok: true, version };
}

/**
 * 選んだ版を有効にする。有効な版は 1 つだけ（部分ユニーク索引）なので、
 * 先にその戦略の他の版を無効にしてから、選んだ版を有効にする。
 * 有効にするのに失敗したら、元の有効な版に戻す。
 */
export async function activateVersion(
  supabase: SupabaseClient,
  strategy: StoreStrategy,
  id: unknown,
): Promise<StoreResult> {
  if (typeof id !== "string" || !UUID_RE.test(id)) return { ok: false, error: "版が見つかりません" };

  const target = await supabase
    .from("screening_conditions")
    .select("id")
    .eq("strategy", strategy)
    .eq("id", id);
  if (target.error) return { ok: false, error: ACTIVATE_ERROR };
  if (!target.data?.length) return { ok: false, error: "版が見つかりません" };

  const current = await supabase
    .from("screening_conditions")
    .select("id")
    .eq("strategy", strategy)
    .eq("is_active", true);
  if (current.error) return { ok: false, error: ACTIVATE_ERROR };
  const previous = ((current.data ?? []) as { id: string }[]).map((r) => r.id);

  const off = await supabase
    .from("screening_conditions")
    .update({ is_active: false })
    .eq("strategy", strategy)
    .neq("id", id);
  if (off.error) return { ok: false, error: ACTIVATE_ERROR };

  const on = await supabase
    .from("screening_conditions")
    .update({ is_active: true })
    .eq("strategy", strategy)
    .eq("id", id);
  if (on.error) {
    if (previous.length > 0) {
      await supabase
        .from("screening_conditions")
        .update({ is_active: true })
        .eq("strategy", strategy)
        .in("id", previous);
    }
    return { ok: false, error: ACTIVATE_ERROR };
  }
  return { ok: true };
}
