import type { SupabaseClient } from "@supabase/supabase-js";
import { type Framework, type Verdict, validateReportInput } from "./validate";

export type ReportRow = {
  id: string;
  framework: Framework;
  verdict: Verdict;
  body: string;
  sources: string[];
  hypothesisId: string | null;
  createdAt: string;
};

export type HypothesisOption = { id: string; body: string; status: string };

type Raw = {
  id: string;
  framework: Framework;
  verdict: Verdict;
  body: string;
  sources: unknown;
  hypothesis_id: string | null;
  created_at: string;
};

const SAVE_ERROR = "保存できませんでした。時間をおいてもう一度試してください";

/** その銘柄の AI 分析レポートを新しい順に読む（RLS で自分の分だけ返る）。 */
export async function loadReports(supabase: SupabaseClient, code: string): Promise<ReportRow[]> {
  const res = await supabase
    .from("analysis_reports")
    .select("id, framework, verdict, body, sources, hypothesis_id, created_at")
    .eq("code", code)
    .order("created_at", { ascending: false });
  if (res.error) throw new Error(`AI 分析レポートを読めませんでした: ${res.error.message}`);
  return ((res.data ?? []) as unknown as Raw[]).map((r) => ({
    id: r.id,
    framework: r.framework,
    verdict: r.verdict,
    body: r.body,
    sources: Array.isArray(r.sources) ? r.sources.filter((s) => typeof s === "string") : [],
    hypothesisId: r.hypothesis_id,
    createdAt: r.created_at,
  }));
}

/** レポートにひも付けられる、その銘柄の仮説を新しい順に読む。 */
export async function loadHypothesisOptions(
  supabase: SupabaseClient,
  code: string,
): Promise<HypothesisOption[]> {
  const res = await supabase
    .from("hypotheses")
    .select("id, body, status")
    .eq("code", code)
    .order("created_at", { ascending: false });
  if (res.error) throw new Error(`仮説を読めませんでした: ${res.error.message}`);
  return (res.data ?? []) as unknown as HypothesisOption[];
}

/** 貼り戻したレポートを保存する。user_id は DB の既定値（auth.uid()）が入る。 */
export async function saveReport(
  supabase: SupabaseClient,
  input: Parameters<typeof validateReportInput>[0],
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const v = validateReportInput(input);
  if (!v.ok) return v;
  const { data, error } = await supabase.from("analysis_reports").insert({
    code: v.value.code,
    framework: v.value.framework,
    verdict: v.value.verdict,
    body: v.value.body,
    hypothesis_id: v.value.hypothesisId,
    sources: v.value.sources,
  }).select("id");
  const id = (data as { id: string }[] | null)?.[0]?.id;
  return error || !id ? { ok: false, error: SAVE_ERROR } : { ok: true, id };
}
