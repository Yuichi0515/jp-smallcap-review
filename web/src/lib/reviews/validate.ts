export const BODY_MAX_LENGTH = 5000;
export const AI_RESULT_MAX_LENGTH = 20000;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type ReviewInput = { periodStart: string; periodEnd: string; body: string };
export type ReviewValidation = { ok: true; value: ReviewInput } | { ok: false; error: string };

function isValidDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s;
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** 直近の月曜から日曜（今日が日曜ならその週）。today は YYYY-MM-DD。 */
export function defaultPeriod(today: string): { start: string; end: string } {
  const t = new Date(`${today}T00:00:00Z`);
  const back = (t.getUTCDay() + 6) % 7; // 月曜からの日数
  const start = new Date(t);
  start.setUTCDate(t.getUTCDate() - back);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  return { start: ymd(start), end: ymd(end) };
}

/** 振り返りの入力を検証する。開始が終了より後ならエラー。 */
export function validateReviewInput(input: {
  periodStart?: unknown;
  periodEnd?: unknown;
  body?: unknown;
}): ReviewValidation {
  const periodStart = typeof input.periodStart === "string" ? input.periodStart.trim() : "";
  const periodEnd = typeof input.periodEnd === "string" ? input.periodEnd.trim() : "";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!isValidDate(periodStart)) return { ok: false, error: "開始日を日付で入力してください" };
  if (!isValidDate(periodEnd)) return { ok: false, error: "終了日を日付で入力してください" };
  if (periodStart > periodEnd) {
    return { ok: false, error: "開始日は終了日以前にしてください" };
  }
  if (!body) return { ok: false, error: "振り返りの本文を入力してください" };
  if (body.length > BODY_MAX_LENGTH) {
    return { ok: false, error: `本文は ${BODY_MAX_LENGTH} 文字までです` };
  }
  return { ok: true, value: { periodStart, periodEnd, body } };
}

/** 貼り戻す分析結果を検証する。 */
export function validateAiResult(
  input: unknown,
): { ok: true; value: string } | { ok: false; error: string } {
  const v = typeof input === "string" ? input.trim() : "";
  if (!v) return { ok: false, error: "分析結果を貼り付けてください" };
  if (v.length > AI_RESULT_MAX_LENGTH) {
    return { ok: false, error: `分析結果は ${AI_RESULT_MAX_LENGTH} 文字までです` };
  }
  return { ok: true, value: v };
}
