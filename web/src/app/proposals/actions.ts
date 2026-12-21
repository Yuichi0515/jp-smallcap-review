"use server";

import { revalidatePath } from "next/cache";
import { decideProposal, saveProposal } from "@/lib/proposals/store";
import { createClient } from "@/lib/supabase/server";

export type ProposalFormState = { error: string | null };

/** 貼り戻した改善提案を保存する。 */
export async function createProposal(
  _prev: ProposalFormState,
  formData: FormData,
): Promise<ProposalFormState> {
  const supabase = await createClient();
  const r = await saveProposal(supabase, {
    periodMonth: formData.get("periodMonth"),
    target: formData.get("target"),
    body: formData.get("body"),
  });
  if (!r.ok) return { error: r.error };
  revalidatePath("/proposals");
  return { error: null };
}

/** 提案を採用か見送りにする。 */
export async function decideProposalAction(
  _prev: ProposalFormState,
  formData: FormData,
): Promise<ProposalFormState> {
  const supabase = await createClient();
  const r = await decideProposal(supabase, {
    id: formData.get("id"),
    decision: formData.get("decision"),
    note: formData.get("note"),
  });
  if (!r.ok) return { error: r.error };
  revalidatePath("/proposals");
  return { error: null };
}
