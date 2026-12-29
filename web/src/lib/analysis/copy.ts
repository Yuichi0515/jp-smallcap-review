// 銘柄ページの「分析用の文章をコピー」に使うデータの読み込みと、文章の組み立て。
import type { SupabaseClient } from "@supabase/supabase-js";
import { CANDIDATE_STRATEGIES, type CandidateStrategy } from "../candidates/load";
import { HYPOTHESIS_STATUSES, type HypothesisStatus } from "../hypotheses/load";
import type { Holding } from "../plan/calc";
import { buildAnalysisPrompt, type PromptCompany, type PromptHypothesis } from "./prompt";
import type { TargetPick } from "./targets";
import { FRAMEWORKS, type Framework } from "./validate";

/** 視点ごとの有効な指示文。無い視点は入れない。 */
export type TemplateMap = Partial<Record<Framework, { body: string; version: number }>>;

/** 順位の良い順、スコアの高い順、戦略の並びの順にする。 */
export function sortPicks(picks: TargetPick[]): TargetPick[] {
  const order = (s: CandidateStrategy) => CANDIDATE_STRATEGIES.indexOf(s);
  return [...picks].sort(
    (a, b) => a.rank - b.rank || b.score - a.score || order(a.strategy) - order(b.strategy),
  );
}

/** 視点の初期値。最新の候補で順位がいちばん良い戦略。候補に無ければ合流。 */
export function initialFramework(picks: TargetPick[]): Framework {
  return sortPicks(picks)[0]?.strategy ?? "merged";
}

const isStrategy = (v: string): v is CandidateStrategy =>
  (CANDIDATE_STRATEGIES as readonly string[]).includes(v);
const isFramework =(v: unknown): v is Framework =>
  typeof v === "string" && (FRAMEWORKS as readonly string[]).includes(v);

/** 本人の有効な指示文を読む。読めないときは空（既定の文を使う）。画面は止めない。 */
export async function loadActiveTemplates(supabase: SupabaseClient): Promise<TemplateMap> {
  try {
    const q = supabase.from("analysis_templates").select("framework, version, body");
    const res = await q.eq("is_active", true);
    const out: TemplateMap = {};
    for (const r of (res.error ? [] : (res.data ?? [])) as Record<string, unknown>[]) {
      const version = Number(r.version);
      if (!isFramework(r.framework) || typeof r.body !== "string" || r.body === "") continue;
      if (Number.isInteger(version) && version >= 1) out[r.framework] = { body: r.body, version };
    }
    return out;
  } catch {
    return {};
  }
}

const num = (v: unknown): number | null =>
  v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);

/** その会社の、戦略ごとに最新の候補（順位とスコアがあるもの）と、合流の選定理由を読む。 */
export async function loadCompanyPicks(
  supabase: SupabaseClient,
  code: string,
): Promise<{ picks: TargetPick[]; mergedReasons: unknown }> {
  const res = await supabase
    .from("candidates")
    .select("strategy, run_date, rank, score, reasons")
    .eq("code", code)
    .order("run_date", { ascending: false });
  if (res.error) throw new Error(`候補を読めませんでした: ${res.error.message}`);
  const seen = new Set<string>();
  const picks: TargetPick[] = [];
  let mergedReasons: unknown = null;
  for (const r of (res.data ?? []) as Record<string, unknown>[]) {
    const strategy = String(r.strategy);
    if (seen.has(strategy) || !isStrategy(strategy)) continue;
    seen.add(strategy);
    if (strategy === "merged") mergedReasons = r.reasons ?? null;
    const [rank, score] = [num(r.rank), num(r.score)];
    if (rank !== null && score !== null) picks.push({ strategy, rank, score });
  }
  return { picks: sortPicks(picks), mergedReasons };
}

/** その会社の仮説を新しい順に読む。 */
export async function loadPromptHypotheses(
  supabase: SupabaseClient,
  code: string,
): Promise<PromptHypothesis[]> {
  const res = await supabase
    .from("hypotheses")
    .select("body, status, created_at")
    .eq("code", code)
    .order("created_at", { ascending: false });
  if (res.error) throw new Error(`仮説を読めませんでした: ${res.error.message}`);
  return ((res.data ?? []) as { body: string; status: string; created_at: string }[])
    .filter((h) => (HYPOTHESIS_STATUSES as readonly string[]).includes(h.status))
    .map((h) => ({
      body: h.body,
      status: h.status as HypothesisStatus,
      createdDate: h.created_at.slice(0, 10),
    }));
}

/** 視点ごとの分析用の文章を組み立てる。指示文が無い視点は null を渡して既定の文（版は 0）にする。 */
export function buildPromptsByFramework(args: {
  date: string;
  company: PromptCompany;
  holdings: Holding[];
  templates: TemplateMap;
}): Record<Framework, string> {
  const entries = FRAMEWORKS.map((f) => {
    const t = args.templates[f];
    const prompt = buildAnalysisPrompt({
      date: args.date,
      instruction: t?.body ?? null,
      templateVersion: t?.version ?? 0,
      strategy: f,
      company: args.company,
      holdings: args.holdings,
    });
    return [f, prompt] as const;
  });
  return Object.fromEntries(entries) as Record<Framework, string>;
}
