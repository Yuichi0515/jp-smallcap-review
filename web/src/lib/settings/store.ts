import type { SupabaseClient } from "@supabase/supabase-js";
import { ALL_RULE_TYPES, DEFAULT_RULES, type RuleSetting, type RuleType } from "./defaults";

type Raw = {
  type: string;
  enabled: boolean;
  priority: RuleSetting["priority"];
  params: Record<string, unknown> | null;
};

const SAVE_ERROR = "保存できませんでした。時間をおいてもう一度試してください";

/** 自分の notification_rules を読み、行が無い種類は初期値で埋める（RLS で自分の分だけ返る）。 */
export async function loadRules(supabase: SupabaseClient): Promise<Record<RuleType, RuleSetting>> {
  const res = await supabase.from("notification_rules").select("type, enabled, priority, params");
  if (res.error) throw new Error(`通知の設定を読めませんでした: ${res.error.message}`);
  const rows = new Map(((res.data ?? []) as unknown as Raw[]).map((r) => [r.type, r]));
  const out = {} as Record<RuleType, RuleSetting>;
  for (const type of ALL_RULE_TYPES) {
    const d = DEFAULT_RULES[type];
    const r = rows.get(type);
    out[type] = r
      ? { enabled: r.enabled, priority: r.priority, params: { ...d.params, ...(r.params ?? {}) } }
      : { enabled: d.enabled, priority: d.priority, params: { ...d.params } };
  }
  return out;
}

/** 14 種類すべてを (user_id, type) で upsert し、updated_at を更新する。 */
export async function saveRules(
  supabase: SupabaseClient,
  userId: string,
  rules: Record<RuleType, RuleSetting>,
  now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  const rows = ALL_RULE_TYPES.map((type) => ({
    user_id: userId,
    type,
    enabled: rules[type].enabled,
    priority: rules[type].priority,
    params: rules[type].params,
    updated_at: now.toISOString(),
  }));
  const { error } = await supabase.from("notification_rules").upsert(rows, { onConflict: "user_id,type" });
  return error ? { ok: false, error: SAVE_ERROR } : { ok: true };
}
