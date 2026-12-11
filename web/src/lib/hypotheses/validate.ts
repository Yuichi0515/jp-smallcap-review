export const BODY_MAX_LENGTH = 2000;

export type HypothesisInput = { code: string; body: string };

export type ValidationResult = { ok: true; value: HypothesisInput } | { ok: false; error: string };

/** 仮説の入力を検証する。前後の空白は取り除く。 */
export function validateHypothesisInput(input: {
  code?: unknown;
  body?: unknown;
}): ValidationResult {
  const code = typeof input.code === "string" ? input.code.trim() : "";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!code) return { ok: false, error: "銘柄コードがありません" };
  if (!body) return { ok: false, error: "仮説の本文を入力してください" };
  if (body.length > BODY_MAX_LENGTH) {
    return { ok: false, error: `本文は ${BODY_MAX_LENGTH} 文字までです` };
  }
  return { ok: true, value: { code, body } };
}
