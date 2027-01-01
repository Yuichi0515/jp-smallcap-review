// 仮説の条件（きっかけ、判断する日、当たりと外れの条件、不安）。「なぜ有望か」は仮説の本文に入れる。
import type { SupabaseClient } from "@supabase/supabase-js";
import { readAnalysisJson } from "../analysis/validate";

export const CONDITION_MAX_LENGTH = 1000;
export const CHECK_ROWS = 3;

export const CHECK_METRICS = ["price", "op_growth", "sales_growth"] as const;
export type CheckMetric = (typeof CHECK_METRICS)[number];
export const CHECK_METRIC_LABELS: Record<CheckMetric, string> = {
  price: "株価（円）",
  op_growth: "営業増益率（%）",
  sales_growth: "増収率（%）",
};
export const CHECK_OPS = [">=", "<="] as const;
export type CheckOp = (typeof CHECK_OPS)[number];
export const CHECK_OP_LABELS: Record<CheckOp, string> = { ">=": "以上", "<=": "以下" };

/** 数字で判定できる条件。value は、株価なら円、伸びなら割合（10% は 0.1）。 */
export type NumberCheck = { metric: CheckMetric; op: CheckOp; value: number };

export const CONDITION_TEXTS = [
  ["catalyst", "何がきっかけで上がるか"],
  ["win_condition", "当たりの条件"],
  ["lose_condition", "外れの条件"],
  ["biggest_worry", "一番の不安"],
] as const;
type TextKey = (typeof CONDITION_TEXTS)[number][0];

/** キーは DB の列の名前と同じ。 */
export type HypothesisConditions = Record<TextKey, string | null> & {
  judge_on: string | null;
  win_checks: NumberCheck[];
  lose_checks: NumberCheck[];
};
export type HypothesisDraft = { reason: string } & HypothesisConditions;

export const CONDITION_COLUMNS =
  "catalyst, judge_on, win_condition, lose_condition, biggest_worry, win_checks, lose_checks";

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const oneOf = <T extends string>(all: readonly T[], v: unknown): T | null =>
  all.find((x) => x === v) ?? null;

/** 実在する日付（YYYY-MM-DD）だけを返す。 */
function date(v: unknown): string | null {
  const s = text(v);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}

function checks(v: unknown): NumberCheck[] {
  const out: NumberCheck[] = [];
  for (const r of Array.isArray(v) ? v : []) {
    const { metric, op, value } = (r ?? {}) as Record<string, unknown>;
    const m = oneOf(CHECK_METRICS, metric);
    const o = oneOf(CHECK_OPS, op);
    const n = typeof value === "number" || text(value) ? Number(value) : Number.NaN;
    if (m && o && Number.isFinite(n) && (m !== "price" || n > 0)) out.push({ metric: m, op: o, value: n });
  }
  return out.slice(0, CHECK_ROWS);
}

/** DB の行や AI の回答から条件を読む。読めない項目は null か空にする。 */
export function readConditions(raw: Record<string, unknown>): HypothesisConditions {
  return {
    catalyst: text(raw.catalyst),
    judge_on: date(raw.judge_on),
    win_condition: text(raw.win_condition),
    lose_condition: text(raw.lose_condition),
    biggest_worry: text(raw.biggest_worry),
    win_checks: checks(raw.win_checks),
    lose_checks: checks(raw.lose_checks),
  };
}

/** 分析の回答から仮説の案を読む。「今すぐ買う」でない、または「なぜ有望か」が無ければ null。 */
export function parseHypothesisDraft(body: string): HypothesisDraft | null {
  const data = readAnalysisJson(body);
  const h = data?.verdict === "buy_now" ? data.hypothesis : null;
  if (typeof h !== "object" || h === null || Array.isArray(h)) return null;
  const raw = h as Record<string, unknown>;
  const reason = text(raw.reason);
  return reason ? { reason, ...readConditions(raw) } : null;
}

/** 条件の表示。例:「株価が 1,300 円以上」「営業増益率が 10% 以上」 */
export function formatCheck(c: NumberCheck): string {
  const value = displayValue(c).toLocaleString("ja-JP", { maximumFractionDigits: 2 });
  const [name, unit] = CHECK_METRIC_LABELS[c.metric].replace("）", "").split("（");
  return `${name}が ${value}${unit === "円" ? " 円" : "% "}${CHECK_OP_LABELS[c.op]}`;
}

/** 入力欄の値。伸びは % にする。 */
export function displayValue(c: NumberCheck): number {
  return c.metric === "price" ? c.value : Number((c.value * 100).toFixed(4));
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** 数字の条件の入力欄（{side}_metric_0 など）を読む。値が空の行は使わない。 */
function checksFromForm(side: "win" | "lose", get: (name: string) => unknown): Result<NumberCheck[]> {
  const rows: NumberCheck[] = [];
  for (let i = 0; i < CHECK_ROWS; i++) {
    const v = text(get(`${side}_value_${i}`));
    if (v === null) continue;
    const metric = get(`${side}_metric_${i}`);
    const value = metric === "price" ? Number(v) : Number((Number(v) / 100).toFixed(6));
    const row = checks([{ metric, op: get(`${side}_op_${i}`), value }])[0];
    if (!row) return { ok: false, error: "数字の条件が正しくありません。値は半角の数字で入れてください" };
    rows.push(row);
  }
  return { ok: true, value: rows };
}

/** 入力された条件を検証する。どの項目も空でよい。today は日本時間の日付（YYYY-MM-DD）。 */
export function validateConditions(
  get: (name: string) => unknown,
  today: string,
): Result<HypothesisConditions> {
  for (const [key, label] of CONDITION_TEXTS) {
    if ((text(get(key)) ?? "").length > CONDITION_MAX_LENGTH) {
      return { ok: false, error: `「${label}」は ${CONDITION_MAX_LENGTH} 文字までです` };
    }
  }
  const judgeOn = date(get("judge_on"));
  if (text(get("judge_on")) && (!judgeOn || judgeOn <= today)) {
    return { ok: false, error: "判断する日は、明日以降の日付にしてください" };
  }
  const win = checksFromForm("win", get);
  if (!win.ok) return win;
  const lose = checksFromForm("lose", get);
  if (!lose.ok) return lose;
  const texts = Object.fromEntries(CONDITION_TEXTS.map(([key]) => [key, get(key)]));
  return {
    ok: true,
    value: { ...readConditions(texts), judge_on: judgeOn, win_checks: win.value, lose_checks: lose.value },
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ReportDraft = { reportId: string; hypothesisId: string | null; draft: HypothesisDraft | null };

/** その会社の分析レポートから仮説の案を読む。レポートが無ければ null。 */
export async function loadReportDraft(
  supabase: SupabaseClient,
  reportId: unknown,
  code: string,
): Promise<ReportDraft | null> {
  if (typeof reportId !== "string" || !UUID_RE.test(reportId)) return null;
  const res = await supabase
    .from("analysis_reports")
    .select("id, body, hypothesis_id")
    .eq("id", reportId)
    .eq("code", code)
    .limit(1);
  if (res.error) throw new Error(`AI 分析レポートを読めませんでした: ${res.error.message}`);
  const r = ((res.data ?? []) as { id: string; body: string; hypothesis_id: string | null }[])[0];
  return r ? { reportId: r.id, hypothesisId: r.hypothesis_id, draft: parseHypothesisDraft(r.body) } : null;
}
