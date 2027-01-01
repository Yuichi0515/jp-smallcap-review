export const REPORT_MAX_LENGTH = 50000;
export const SOURCES_MAX = 50;

export const FRAMEWORKS = ["kiyohara", "endo", "merged"] as const;
export type Framework = (typeof FRAMEWORKS)[number];
export const FRAMEWORK_LABELS: Record<Framework, string> = {
  kiyohara: "清原流",
  endo: "遠藤流",
  merged: "合流",
};

export const VERDICTS = ["buy_now", "watch", "avoid"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const VERDICT_LABELS: Record<Verdict, string> = {
  buy_now: "今すぐ買う",
  watch: "カタリストが出るまで監視",
  avoid: "手出し無用",
};

export type ReportInput = {
  code: string;
  framework: Framework;
  verdict: Verdict;
  body: string;
  hypothesisId: string | null;
  sources: string[];
};

// URL は ASCII の文字だけとし、かっこや日本語の文字が来たらそこで切る
const URL_RE = /https?:\/\/[!#$%&*+,\-./0-9:;=?@A-Z_a-z~]+/g;
// 文末の句読点は URL に含めない
const TRAILING_RE = /[.,:;!?]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 本文から参照元の URL を出てきた順に重複なく拾う（最大 SOURCES_MAX 件）。 */
export function extractSources(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(URL_RE)) {
    const url = m[0].replace(TRAILING_RE, "");
    if (!out.includes(url)) out.push(url);
    if (out.length >= SOURCES_MAX) break;
  }
  return out;
}

const JSON_BLOCK_RE = /```json[ \t]*\r?\n([\s\S]*?)```/g;

/** 本文の最後の ```json のかたまりを読む。format が違えば null（例外は投げない）。 */
export function readAnalysisJson(
  body: string,
  format = "jpsc-analysis-v1",
): Record<string, unknown> | null {
  let last: string | null = null;
  for (const m of body.matchAll(JSON_BLOCK_RE)) last = m[1];
  if (last === null) return null;
  try {
    const data: unknown = JSON.parse(last);
    if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
    const record = data as Record<string, unknown>;
    return record.format === format ? record : null;
  } catch {
    return null;
  }
}

/** 本文の JSON から結論を読む。正しい値でなければ null。 */
export function parseVerdictJson(body: string): Verdict | null {
  const verdict = readAnalysisJson(body)?.verdict;
  return (VERDICTS as readonly unknown[]).includes(verdict) ? (verdict as Verdict) : null;
}

/** 結論を決める。末尾の JSON が読めればそれを使い、無ければ本文から推測する（手出し無用 → 監視 → 今すぐ買う の順、無ければ null）。 */
export function guessVerdict(body: string): Verdict | null {
  const fromJson = parseVerdictJson(body);
  if (fromJson) return fromJson;
  const order: Verdict[] = ["avoid", "watch", "buy_now"];
  return order.find((v) => body.includes(VERDICT_LABELS[v])) ?? null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** 貼り戻したレポートの入力を検証する。 */
export function validateReportInput(input: {
  code?: unknown;
  framework?: unknown;
  verdict?: unknown;
  body?: unknown;
  hypothesisId?: unknown;
}): { ok: true; value: ReportInput } | { ok: false; error: string } {
  const code = str(input.code);
  const framework = str(input.framework);
  const verdict = str(input.verdict);
  const body = str(input.body);
  const hypothesisId = str(input.hypothesisId);
  if (!code) return { ok: false, error: "銘柄が見つかりません" };
  if (!(FRAMEWORKS as readonly string[]).includes(framework)) {
    return { ok: false, error: "分析の視点（清原流・遠藤流・合流）を選んでください" };
  }
  if (!(VERDICTS as readonly string[]).includes(verdict)) {
    return { ok: false, error: "結論を選んでください" };
  }
  if (!body) return { ok: false, error: "レポートを貼り付けてください" };
  if (body.length > REPORT_MAX_LENGTH) {
    return { ok: false, error: `レポートは ${REPORT_MAX_LENGTH} 文字までです` };
  }
  if (hypothesisId && !UUID_RE.test(hypothesisId)) {
    return { ok: false, error: "ひも付ける仮説が見つかりません" };
  }
  return {
    ok: true,
    value: {
      code,
      framework: framework as Framework,
      verdict: verdict as Verdict,
      body,
      hypothesisId: hypothesisId || null,
      sources: extractSources(body),
    },
  };
}
