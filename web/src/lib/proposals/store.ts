import type { SupabaseClient } from "@supabase/supabase-js";
import { validateDecisionInput, validateProposalInput, type Target } from "./validate";

export type ProposalRow = {
  id: string;
  periodMonth: string | null;
  target: Target;
  body: string;
  status: "proposed" | "adopted" | "rejected";
  decisionNote: string | null;
};

type Raw = {
  id: string;
  period_month: string | null;
  target: Target;
  body: string;
  status: ProposalRow["status"];
  decision_note: string | null;
};

const SAVE_ERROR = "保存できませんでした。時間をおいてもう一度試してください";

/** 提案を月の新しい順、同じ月は作った新しい順に読む（RLS で自分の分だけ返る）。 */
export async function loadProposals(supabase: SupabaseClient): Promise<ProposalRow[]> {
  const res = await supabase
    .from("improvement_proposals")
    .select("id, period_month, target, body, status, decision_note")
    .order("period_month", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (res.error) throw new Error(`改善提案を読めませんでした: ${res.error.message}`);
  return ((res.data ?? []) as unknown as Raw[]).map((r) => ({
    id: r.id,
    periodMonth: r.period_month,
    target: r.target,
    body: r.body,
    status: r.status,
    decisionNote: r.decision_note,
  }));
}

/** 貼り戻した提案を状態 proposed で保存する。user_id は DB の既定値が入る。 */
export async function saveProposal(
  supabase: SupabaseClient,
  input: { periodMonth: unknown; target: unknown; body: unknown },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = validateProposalInput(input);
  if (!v.ok) return v;
  const { error } = await supabase.from("improvement_proposals").insert({
    period_month: v.value.periodMonth,
    target: v.value.target,
    body: v.value.body,
    status: "proposed",
  });
  return error ? { ok: false, error: SAVE_ERROR } : { ok: true };
}

/** 検討中の提案を採用か見送りにする。決め済みなら保存しない。 */
export async function decideProposal(
  supabase: SupabaseClient,
  input: { id: unknown; decision: unknown; note: unknown },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = validateDecisionInput(input);
  if (!v.ok) return v;
  const { data, error } = await supabase
    .from("improvement_proposals")
    .update({
      status: v.value.decision,
      decision_note: v.value.note,
      decided_at: new Date().toISOString(),
    })
    .eq("id", v.value.id)
    .eq("status", "proposed")
    .select("id");
  if (error) return { ok: false, error: SAVE_ERROR };
  if (!data || data.length === 0) {
    const cur = await supabase.from("improvement_proposals").select("status").eq("id", v.value.id);
    const rows = (cur.data ?? []) as { status: string }[];
    if (!cur.error && rows.length > 0) return { ok: false, error: "すでに決めた提案です" };
    return { ok: false, error: "提案が見つかりません" };
  }
  return { ok: true };
}
