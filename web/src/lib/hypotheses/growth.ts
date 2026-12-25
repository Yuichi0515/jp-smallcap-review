import type { SupabaseClient } from "@supabase/supabase-js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GROWTH_ANSWERS = ["yes", "no", "unknown"] as const;
export type GrowthAnswer = (typeof GROWTH_ANSWERS)[number];

export const GROWTH_ANSWER_LABELS: Record<GrowthAnswer, string> = {
  yes: "はい",
  no: "いいえ",
  unknown: "不明",
};

export const GROWTH_NOTE_MAX_LENGTH = 500;

export type GrowthCheck = { graduates: GrowthAnswer; product: GrowthAnswer; note: string };

export const DEFAULT_GROWTH_CHECK: GrowthCheck = {
  graduates: "unknown",
  product: "unknown",
  note: "",
};

export type GrowthValidation = { ok: true; value: GrowthCheck } | { ok: false; error: string };

function parseAnswer(value: unknown): GrowthAnswer | null {
  return typeof value === "string" && (GROWTH_ANSWERS as readonly string[]).includes(value)
    ? (value as GrowthAnswer)
    : null;
}

/** 将来性の確認の入力を検証する。3 つの値以外と、500 文字を超えるメモはエラー。 */
export function validateGrowthCheck(input: {
  graduates?: unknown;
  product?: unknown;
  note?: unknown;
}): GrowthValidation {
  const graduates = parseAnswer(input.graduates);
  if (!graduates) return { ok: false, error: "高学歴の新卒社員の答えが正しくありません" };
  const product = parseAnswer(input.product);
  if (!product) return { ok: false, error: "みんなが欲しい商品の答えが正しくありません" };
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > GROWTH_NOTE_MAX_LENGTH) {
    return { ok: false, error: `メモは ${GROWTH_NOTE_MAX_LENGTH} 文字までです` };
  }
  return { ok: true, value: { graduates, product, note } };
}

/** 2 つとも「いいえ」なら true（見送りの目安）。 */
export function isBothNo(check: GrowthCheck): boolean {
  return check.graduates === "no" && check.product === "no";
}

export type GrowthLoadResult =
  | { ok: true; check: GrowthCheck }
  | { ok: false; error: string };

/**
 * 将来性の確認を読む。行が無ければ両方「不明」。
 * テーブルが無い、または読めないときは throw せず ok: false を返し、画面のこの欄だけを失敗にする。
 */
export async function loadGrowthCheck(
  supabase: SupabaseClient,
  hypothesisId: string,
): Promise<GrowthLoadResult> {
  try {
    const res = await supabase
      .from("hypothesis_growth_checks")
      .select("graduates, product, note")
      .eq("hypothesis_id", hypothesisId)
      .limit(1);
    if (res.error) return { ok: false, error: "読み込めませんでした" };
    const row = ((res.data ?? []) as unknown as {
      graduates: unknown;
      product: unknown;
      note: string | null;
    }[])[0];
    if (!row) return { ok: true, check: { ...DEFAULT_GROWTH_CHECK } };
    return {
      ok: true,
      check: {
        graduates: parseAnswer(row.graduates) ?? "unknown",
        product: parseAnswer(row.product) ?? "unknown",
        note: row.note ?? "",
      },
    };
  } catch {
    return { ok: false, error: "読み込めませんでした" };
  }
}

export type GrowthSaveResult = { ok: true } | { ok: false; error: string };

/** 将来性の確認を upsert する（updated_at も更新）。他人の仮説は RLS で拒否される。 */
export async function saveGrowthCheck(
  supabase: SupabaseClient,
  hypothesisId: unknown,
  input: { graduates?: unknown; product?: unknown; note?: unknown },
  now: Date = new Date(),
): Promise<GrowthSaveResult> {
  if (typeof hypothesisId !== "string" || !UUID_RE.test(hypothesisId)) {
    return { ok: false, error: "仮説が見つかりません" };
  }
  const v = validateGrowthCheck(input);
  if (!v.ok) return { ok: false, error: v.error };
  const { error } = await supabase.from("hypothesis_growth_checks").upsert(
    {
      hypothesis_id: hypothesisId,
      graduates: v.value.graduates,
      product: v.value.product,
      note: v.value.note === "" ? null : v.value.note,
      updated_at: now.toISOString(),
    },
    { onConflict: "hypothesis_id" },
  );
  if (error) return { ok: false, error: "保存できませんでした。時間をおいてもう一度試してください" };
  return { ok: true };
}
