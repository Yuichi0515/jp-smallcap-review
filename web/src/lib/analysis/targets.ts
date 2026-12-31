import type { SupabaseClient } from "@supabase/supabase-js";
import { CANDIDATE_STRATEGIES, type CandidateStrategy } from "../candidates/load";
import { toJstDate } from "../stocks/holders";
import { TOB_DOC_TYPES } from "../stocks/tob";

/** 「今日の分析対象」を選ぶ基準。変えるときはここだけ直す。 */
export const TARGET_CRITERIA = {
  /** 基準日の候補のうち、いちばん高いスコアがこの値以上の会社を見る（順位は問わない） */
  minScore: 65,
  /** 連続: 候補に続けて出ている営業日数がこの値以上 */
  minStreakDays: 3,
  /** 連続日数を数えるために読む run_date の数。これ以上続いていれば「以上」と表示する */
  maxStreakDays: 10,
  /** 熱量: volume_ratio がこの値以上 */
  minVolumeRatio: 1.2,
  /** 熱量: ma_gap_25d がこの値より大きい（この値は含まない） */
  minMaGap: 0,
  /** 熱量: temperature がこの値のときは満たさない */
  overheatedTemperature: "過熱",
  /** 利益の裏付け: op_growth がこの値以上 */
  minOpGrowth: 0.1,
  /** 利益の裏付け: growth_rate がこの値以上 */
  minGrowthRate: 0.1,
  /** ma_gap_25d がこの値以下なら、急落した会社として外す（分割は指標の計算で調整済み） */
  splitMaGap: -0.4,
  /** 基準日からこの日数以内に AI 分析レポートがあれば外す */
  reportWindowDays: 30,
  /** 基準日からこの日数以内に公開買付の書類があれば外す */
  tobWindowDays: 180,
  /** 最新の指標にあると外す警告フラグ */
  warningFlags: ["burning_cash", "op_loss_streak"],
} as const;

export type ExcludeReason = "holding" | "analyzed" | "warning" | "tob" | "split";

/** 満たしていないしきい値。 */
export type UnmetCriterion = "streak" | "heat" | "profit";

/** 戦略ごとの候補 1 行。 */
export type CandidateInput = {
  /** 候補を出した日（YYYY-MM-DD） */
  runDate: string;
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
  /** 基準日までに、どれかの戦略の候補に続けて出ている営業日数 */
  streak: number;
};

export type ExcludedCompany = TargetCompany & { reasons: ExcludeReason[] };

/** 外す理由は無いが、しきい値を満たしていない会社。 */
export type WaitingCompany = TargetCompany & { unmet: UnmetCriterion[] };

export type TargetsResult = {
  targets: TargetCompany[];
  excluded: ExcludedCompany[];
  waiting: WaitingCompany[];
};

/** 最新の指標。値が無いときは null。 */
export type TargetMetrics = {
  volumeRatio: number | null;
  maGap25d: number | null;
  temperature: string | null;
  opGrowth: number | null;
  growthRate: number | null;
  per: number | null;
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
  /** 最新の指標（行が無い会社は入れない） */
  metrics: ReadonlyMap<string, TargetMetrics>;
};

/** YYYY-MM-DD どうしの日数の差（a - b）。 */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

type PickedInput = CandidateInput & { rank: number; score: number };

function isPicked(c: CandidateInput, baseDate: string | null): c is PickedInput {
  return (
    c.runDate === baseDate && c.rank !== null && c.score !== null && c.score >= TARGET_CRITERIA.minScore
  );
}

/** 全戦略を通していちばん新しい run_date。候補が無ければ null。 */
export function latestRunDate(candidates: readonly CandidateInput[]): string | null {
  let latest: string | null = null;
  for (const c of candidates) if (latest === null || c.runDate > latest) latest = c.runDate;
  return latest;
}

/** 会社ごとに、基準日までに候補へ続けて出ている営業日数を数える。営業日は全戦略の run_date の和集合。 */
export function countStreaks(candidates: readonly CandidateInput[]): Map<string, number> {
  const days = [...new Set(candidates.map((c) => c.runDate))]
    .sort()
    .reverse()
    .slice(0, TARGET_CRITERIA.maxStreakDays);
  const seen = new Map<string, Set<string>>();
  for (const c of candidates) {
    const set = seen.get(c.code) ?? new Set<string>();
    set.add(c.runDate);
    seen.set(c.code, set);
  }
  const out = new Map<string, number>();
  for (const [code, set] of seen) {
    let n = 0;
    while (n < days.length && set.has(days[n])) n++;
    out.set(code, n);
  }
  return out;
}

/** 基準日の候補のうちスコアが基準以上のものを、会社ごとに 1 件にまとめる。並びは良い順位、高いスコア、コードの順。 */
export function pickCompanies(candidates: CandidateInput[]): TargetCompany[] {
  const baseDate = latestRunDate(candidates);
  const streaks = countStreaks(candidates);
  const byCode = new Map<string, TargetCompany>();
  for (const c of candidates.filter((x): x is PickedInput => isPicked(x, baseDate))) {
    const e = byCode.get(c.code) ?? { code: c.code, name: c.name, picks: [], streak: streaks.get(c.code) ?? 0 };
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

/** 満たしていないしきい値を調べる。指標が null や行なしなら、そのしきい値は満たさない。 */
export function unmetCriteria(streak: number, m: TargetMetrics | undefined): UnmetCriterion[] {
  const unmet: UnmetCriterion[] = [];
  if (streak < TARGET_CRITERIA.minStreakDays) unmet.push("streak");
  const heat =
    m !== undefined &&
    m.volumeRatio !== null &&
    m.volumeRatio >= TARGET_CRITERIA.minVolumeRatio &&
    m.maGap25d !== null &&
    m.maGap25d > TARGET_CRITERIA.minMaGap &&
    m.temperature !== null &&
    m.temperature !== TARGET_CRITERIA.overheatedTemperature;
  if (!heat) unmet.push("heat");
  const profit =
    m !== undefined &&
    m.opGrowth !== null &&
    m.opGrowth >= TARGET_CRITERIA.minOpGrowth &&
    m.growthRate !== null &&
    m.growthRate >= TARGET_CRITERIA.minGrowthRate &&
    m.per !== null;
  if (!profit) unmet.push("profit");
  return unmet;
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
  const gap = facts.metrics.get(code)?.maGap25d ?? null;
  if (gap !== null && gap <= TARGET_CRITERIA.splitMaGap) reasons.push("split");
  return reasons;
}

/** 候補から今日の分析対象を選び、外した会社と様子を見る会社を別に返す。DB には触らない。 */
export function selectTargets(
  candidates: CandidateInput[],
  today: string,
  facts: TargetFacts,
): TargetsResult {
  const targets: TargetCompany[] = [];
  const excluded: ExcludedCompany[] = [];
  const waiting: WaitingCompany[] = [];
  for (const company of pickCompanies(candidates)) {
    const reasons = excludeReasons(company.code, today, facts);
    if (reasons.length > 0) {
      excluded.push({ ...company, reasons });
      continue;
    }
    const unmet = unmetCriteria(company.streak, facts.metrics.get(company.code));
    if (unmet.length === 0) targets.push(company);
    else waiting.push({ ...company, unmet });
  }
  return { targets, excluded, waiting };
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

/** 戦略ごとに、新しい順に最大 maxStreakDays 回分の run_date を読む。 */
async function loadRunDates(supabase: SupabaseClient, strategy: CandidateStrategy): Promise<string[]> {
  const dates: string[] = [];
  for (let from = 0; dates.length < TARGET_CRITERIA.maxStreakDays; from += PAGE) {
    const { data, error } = await supabase
      .from("candidates")
      .select("run_date")
      .eq("strategy", strategy)
      .order("run_date", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`候補の実行日を読めませんでした: ${error.message}`);
    const rows = (data ?? []) as Row[];
    for (const r of rows) {
      const d = String(r.run_date);
      if (!dates.includes(d) && dates.length < TARGET_CRITERIA.maxStreakDays) dates.push(d);
    }
    if (rows.length < PAGE) break;
  }
  return dates;
}

/** 戦略ごとに、直近 maxStreakDays 回分の run_date の候補を（順位を問わず）読む。 */
async function loadCandidateInputs(supabase: SupabaseClient): Promise<CandidateInput[]> {
  const out: CandidateInput[] = [];
  for (const strategy of CANDIDATE_STRATEGIES) {
    const dates = await loadRunDates(supabase, strategy);
    if (dates.length === 0) continue;
    const rows = await fetchAll("候補", (from, to) =>
      supabase
        .from("candidates")
        .select("run_date, code, score, rank, stocks(name)")
        .eq("strategy", strategy)
        .in("run_date", dates)
        .order("run_date", { ascending: false })
        .order("rank", { ascending: true })
        .order("code", { ascending: true })
        .range(from, to),
    );
    for (const r of rows as Row[]) {
      const stock = Array.isArray(r.stocks) ? r.stocks[0] : r.stocks;
      out.push({
        runDate: String(r.run_date),
        strategy,
        code: String(r.code),
        name: (stock as { name?: string } | null)?.name ?? null,
        rank: num(r.rank),
        score: num(r.score),
      });
    }
  }
  // 全戦略の和集合で、新しい順に maxStreakDays 回分だけ使う
  const keep = new Set(
    [...new Set(out.map((c) => c.runDate))].sort().reverse().slice(0, TARGET_CRITERIA.maxStreakDays),
  );
  return out.filter((c) => keep.has(c.runDate));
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
  const metricCols = "code, metric_date, flags, volume_ratio, ma_gap_25d, temperature, op_growth, growth_rate, per";
  const [plans, reports, fins, metrics, tobs] = await Promise.all([
    read("保有を", "plans", "code", "code", (q) => q.eq("status", "holding")),
    read("AI 分析レポートを", "analysis_reports", "code, created_at", "created_at"),
    read("決算を", "financial_statements", "code, disclosed_date", "disclosed_date"),
    read("指標を", "metrics_daily", metricCols, "metric_date"),
    read("公開買付の書類を", "edinet_documents", "code, submitted_at, withdrawal_status", "submitted_at", (q) =>
      q.in("doc_type_code", Object.keys(TOB_DOC_TYPES)).gte("submitted_at", `${tobSince}T00:00:00Z`),
    ),
  ]);

  const flags = new Map<string, readonly string[]>();
  const metricsByCode = new Map<string, TargetMetrics>();
  const metricDate = new Map<string, string>();
  for (const r of metrics as Row[]) {
    const code = String(r.code);
    const d = String(r.metric_date);
    if (d > (metricDate.get(code) ?? "")) {
      metricDate.set(code, d);
      flags.set(code, Array.isArray(r.flags) ? r.flags.filter((f) => typeof f === "string") : []);
      metricsByCode.set(code, {
        volumeRatio: num(r.volume_ratio),
        maGap25d: num(r.ma_gap_25d),
        temperature: typeof r.temperature === "string" ? r.temperature : null,
        opGrowth: num(r.op_growth),
        growthRate: num(r.growth_rate),
        per: num(r.per),
      });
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
    metrics: metricsByCode,
  };
}

/** 今日の分析対象を読み込んで選ぶ。today は日本時間の日付（YYYY-MM-DD）。 */
export async function loadTargets(supabase: SupabaseClient, today: string): Promise<TargetsResult> {
  const candidates = await loadCandidateInputs(supabase);
  const baseDate = latestRunDate(candidates);
  const codes = [...new Set(candidates.filter((c) => isPicked(c, baseDate)).map((c) => c.code))];
  if (codes.length === 0) return { targets: [], excluded: [], waiting: [] };
  const facts = await loadTargetFacts(supabase, codes, today);
  return selectTargets(candidates, today, facts);
}
