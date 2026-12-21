export const BODY_MAX_LENGTH = 20000;
export const NOTE_MAX_LENGTH = 2000;

export type Target = "screening" | "analysis";
export type Decision = "adopted" | "rejected";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

/** 提案の入力を検証する。月は YYYY-MM、対象は screening か analysis。 */
export function validateProposalInput(input: {
  periodMonth?: unknown;
  target?: unknown;
  body?: unknown;
}): Validation<{ periodMonth: string; target: Target; body: string }> {
  const periodMonth = typeof input.periodMonth === "string" ? input.periodMonth.trim() : "";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!MONTH_RE.test(periodMonth)) return { ok: false, error: "月を「2026-12」の形で入力してください" };
  if (input.target !== "screening" && input.target !== "analysis") {
    return { ok: false, error: "対象を選んでください" };
  }
  if (!body) return { ok: false, error: "提案の本文を入力してください" };
  if (body.length > BODY_MAX_LENGTH) {
    return { ok: false, error: `本文は ${BODY_MAX_LENGTH} 文字までです` };
  }
  return { ok: true, value: { periodMonth, target: input.target, body } };
}

/** 採用・見送りの入力を検証する。理由は必須。 */
export function validateDecisionInput(input: {
  id?: unknown;
  decision?: unknown;
  note?: unknown;
}): Validation<{ id: string; decision: Decision; note: string }> {
  if (typeof input.id !== "string" || !input.id) return { ok: false, error: "提案が見つかりません" };
  if (input.decision !== "adopted" && input.decision !== "rejected") {
    return { ok: false, error: "採用か見送りを選んでください" };
  }
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!note) return { ok: false, error: "理由を入力してください" };
  if (note.length > NOTE_MAX_LENGTH) {
    return { ok: false, error: `理由は ${NOTE_MAX_LENGTH} 文字までです` };
  }
  return { ok: true, value: { id: input.id, decision: input.decision, note } };
}
