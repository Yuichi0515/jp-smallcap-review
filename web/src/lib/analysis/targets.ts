import type { SupabaseClient } from "@supabase/supabase-js";
import { CANDIDATE_STRATEGIES, type CandidateStrategy } from "../candidates/load";
import { toJstDate } from "../stocks/holders";
import { TOB_DOC_TYPES } from "../stocks/tob";

/** 「今日の分析対象」を選ぶ基準。変えるときはここだけ直す。 */
export const TARGET_CRITERIA = {
  /** 順位がこの値以内の候補を選ぶ */
  maxRank: 3,
  /** スコアがこの値以上の候補を選ぶ */
  minScore: 65,
  /** 基準日からこの日数以内に AI 分析レポートがあれば外す */
  reportWindowDays: 30,
  /** 基準日からこの日数以内に公開買付の書類があれば外す */
  tobWindowDays: 180,
  /** 最新の指標にあると外す警告フラグ */
  warningFlags: ["burning_cash", "op_loss_streak"],
} as const;

export type ExcludeReason = "holding" | "analyzed" | "warning" | "tob";

/** 戦略ごとの最新 run_date の候補 1 行。 */
export type CandidateInput = {
  strategy: CandidateStrategy;
  code: string;
  name: string | null;
  rank: number | null;
  score: number | null;
};

export type TargetPick = { strategy: CandidateStrategy; rank: number; score: number };

export type TargetCompany = {
  code: string;
  name: string | null;
  picks: TargetPick[];
};

export type ExcludedCompany = TargetCompany & { reasons: ExcludeReason[] };

export type TargetsResult = {
  targets: TargetCompany[];
  excluded: ExcludedCompany[];
};

/** 判定に使うデータ（DB から読んだものを銘柄コードごとにまとめたもの）。日付は日本時間の YYYY-MM-DD。 */
export type TargetFacts = {
  holdingCodes: ReadonlySet<string>;
  /** 最後の AI 分析レポートの日（日本時間） */
  lastReportDate: ReadonlyMap<string, string>;
  /** 最後の決算の開示日 */
  lastDisclosedDate: ReadonlyMap<string, string>;
  /** 最新の指標の flags */
  flags: ReadonlyMap<string, readonly string[]>;
  /** 取下げでない公開買付の書類の提出日（日本時間） */
  tobDates: ReadonlyMap<string, readonly string[]>;
};

/** YYYY-MM-DD どうしの日数の差（a - b）。 */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

function isPicked(c: CandidateInput): c is CandidateInput & { rank: number; score: number } {
  return (
    c.rank !== null &&
    c.score !== null &&
    c.rank <= TARGET_CRITERIA.maxRank &&
    c.score >= TARGET_CRITERIA.minScore
  );
}

/** 順位が上位でスコアが基準以上の候補を、会社ごとに 1 件にまとめる。並びは良い順位、高いスコア、コードの順。 */
export function pickCompanies(candidates: CandidateInput[]): TargetCompany[] {
  const byCode = new Map<string, TargetCompany>();
  for (const c of candidates.filter(isPicked)) {
    const e = byCode.get(c.code) ?? { code: c.code, name: c.name, picks: [] };
    e.picks.push({ strategy: c.strategy, rank: c.rank, score: c.score });
    byCode.set(c.code, { ...e, name: e.name ?? c.name });
  }
  const order = (s: CandidateStrategy) => CANDIDATE_STRATEGIES.indexOf(s);
  for (const e of byCode.values()) {
    e.picks.sort((a, b) => a.rank - b.rank || b.score - a.score || order(a.strategy) - order(b.strategy));
  }
  return [...byCode.values()].sort(
    (a, b) =>
      a.picks[0].rank - b.picks[0].rank ||
      b.picks[0].score - a.picks[0].score ||
      a.code.localeCompare(b.code),
  );
}

/** 外す理由を調べる。基準日は日本時間の日付（YYYY-MM-DD）。DB には触らない。 */
export function excludeReasons(code: string, today: string, facts: TargetFacts): ExcludeReason[] {
  const reasons: ExcludeReason[] = [];
  if (facts.holdingCodes.has(code)) reasons.push("holding");

  const reportDate = facts.lastReportDate.get(code);
  if (reportDate && daysBetween(today, reportDate) <= TARGET_CRITERIA.reportWindowDays) {
    // 最後のレポートの日より後に決算が出ていれば、もう一度分析する
    if (!((facts.lastDisclosedDate.get(code) ?? "") > reportDate)) reasons.push("analyzed");
  }
  const bad: readonly string[] = TARGET_CRITERIA.warningFlags;
  if ((facts.flags.get(code) ?? []).some((f) => bad.includes(f))) reasons.push("warning");
  const tob = facts.tobDates.get(code) ?? [];
  if (tob.some((d) => daysBetween(today, d) <= TARGET_CRITERIA.tobWindowDays)) reasons.push("tob");
  return reasons;
}

/** 候補から今日の分析対象を選び、外した会社を理由つきで別に返す。DB には触らない。 */
export function selectTargets(
  candidates: CandidateInput[],
  today: string,
  facts: TargetFacts,
): TargetsResult {
  const targets: TargetCompany[] = [];
  const excluded: ExcludedCompany[] = [];
  for (const company of pickCompanies(candidates)) {
    const reasons = excludeReasons(company.code, today, facts);
    if (reasons.length === 0) targets.push(company);
    else excluded.push({ ...company, reasons });
  }
  return { targets, excluded };
}

// ---- Supabase から読む ----

const PAGE = 1000;

type Page = PromiseLike<{ data: unknown; error: { message: string } | null }>;

/** 1,000 行の上限で欠けないよう、range でページを読み切る。 */
async function fetchAll(what: string, build: (from: number, to: number) => Page): Promise<unknown[]> {
  const all: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(`${what}を読めませんでした: ${error.message}`);
    const rows = (data ?? []) as unknown[];
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}

type Row = Record<string, unknown>;

/** 数値列は文字列で返ることがあるので数値にそろえる。 */
function num(v: unknown): number | null {
  const n = v === null || v === undefined ? Number.NaN : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** コードごとに、日付の文字列がいちばん新しいものを残す。 */
function latestBy(rows: Row[], dateOf: (r: Row) => string): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows) {
    const d = dateOf(r);
    const code = String(r.code);
    if (d !== "-" && d > (m.get(code) ?? "")) m.set(code, d);
  }
  return m;
}

/** 戦略ごとに最新の run_date の、基準の順位以内の候補を読む。 */
async function loadCandidateInputs(supabase: SupabaseClient): Promise<CandidateInput[]> {
  const out: CandidateInput[] = [];
  for (const strategy of CANDIDATE_STRATEGIES) {
    const latest = await supabase
      .from("candidates")
      .select("run_date")
      .eq("strategy", strategy)
      .order("run_date", { ascending: false })
      .limit(1);
    if (latest.error) throw new Error(`候補の実行日を読めませんでした: ${latest.error.message}`);
    const runDate = (latest.data?.[0] as { run_date: string } | undefined)?.run_date;
    if (!runDate) continue;
    const rows = await fetchAll("候補", (from, to) =>
      supabase
        .from("candidates")
        .select("code, score, rank, stocks(name)")
        .eq("strategy", strategy)
        .eq("run_date", runDate)
        .lte("rank", TARGET_CRITERIA.maxRank)
        .order("rank", { ascending: true })
        .order("code", { ascending: true })
        .range(from, to),
    );
    for (const r of rows as Row[]) {
      const stock = Array.isArray(r.stocks) ? r.stocks[0] : r.stocks;
      out.push({
        strategy,
        code: String(r.code),
        name: (stock as { name?: string } | null)?.name ?? null,
        rank: num(r.rank),
        score: num(r.score),
      });
    }
  }
  return out;
}

/** 判定に必要なデータを、候補のコードに絞って読む。 */
export async function loadTargetFacts(
  supabase: SupabaseClient,
  codes: string[],
  today: string,
): Promise<TargetFacts> {
  const tobSince = new Date(Date.parse(`${today}T00:00:00Z`) - TARGET_CRITERIA.tobWindowDays * 86_400_000)
    .toISOString()
    .slice(0, 10);

  type Q = ReturnType<ReturnType<SupabaseClient["from"]>["select"]>;
  const read = (what: string, table: string, cols: string, by: string, f?: (q: Q) => Q) =>
    fetchAll(what, (from, to) => {
      const q = supabase.from(table).select(cols).in("code", codes) as unknown as Q;
      return (f ? f(q) : q).order(by, { ascending: false }).range(from, to);
    });
  const [plans, reports, fins, metrics, tobs] = await Promise.all([
    read("保有を", "plans", "code", "code", (q) => q.eq("status", "holding")),
    read("AI 分析レポートを", "analysis_reports", "code, created_at", "created_at"),
    read("決算を", "financial_statements", "code, disclosed_date", "disclosed_date"),
    read("指標を", "metrics_daily", "code, metric_date, flags", "metric_date"),
    read("公開買付の書類を", "edinet_documents", "code, submitted_at, withdrawal_status", "submitted_at", (q) =>
      q.in("doc_type_code", Object.keys(TOB_DOC_TYPES)).gte("submitted_at", `${tobSince}T00:00:00Z`),
    ),
  ]);

  const flags = new Map<string, readonly string[]>();
  const metricDate = new Map<string, string>();
  for (const r of metrics as Row[]) {
    const code = String(r.code);
    const d = String(r.metric_date);
    if (d > (metricDate.get(code) ?? "")) {
      metricDate.set(code, d);
      flags.set(code, Array.isArray(r.flags) ? r.flags.filter((f) => typeof f === "string") : []);
    }
  }

  const tobDates = new Map<string, string[]>();
  for (const r of tobs as Row[]) {
    if (r.withdrawal_status === "1") continue;
    const d = toJstDate(r.submitted_at);
    if (d === "-") continue;
    const code = String(r.code);
    tobDates.set(code, [...(tobDates.get(code) ?? []), d]);
  }

  return {
    holdingCodes: new Set((plans as Row[]).map((r) => String(r.code))),
    lastReportDate: latestBy(reports as Row[], (r) => toJstDate(r.created_at)),
    lastDisclosedDate: latestBy(fins as Row[], (r) => String(r.disclosed_date)),
    flags,
    tobDates,
  };
}

/** 今日の分析対象を読み込んで選ぶ。today は日本時間の日付（YYYY-MM-DD）。 */
export async function loadTargets(supabase: SupabaseClient, today: string): Promise<TargetsResult> {
  const candidates = await loadCandidateInputs(supabase);
  const codes = [...new Set(candidates.filter(isPicked).map((c) => c.code))];
  if (codes.length === 0) return { targets: [], excluded: [] };
  const facts = await loadTargetFacts(supabase, codes, today);
  return selectTargets(candidates, today, facts);
}
