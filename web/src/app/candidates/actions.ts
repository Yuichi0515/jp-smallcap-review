"use server";

import { revalidatePath } from "next/cache";
import { addCompany, type Company, removeCompany, searchCompanies } from "@/lib/candidates/manual";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";

/** found は、同じ言葉に当てはまる会社が複数あるときの選択肢。 */
export type AddState = { query: string; error: string | null; added: Company | null; found: Company[] };

const text = (v: FormDataEntryValue | null): string => (typeof v === "string" ? v.trim() : "");

/** 証券コードか会社名で会社を足す。1 社に決まればすぐ足し、複数あれば選んでもらう。 */
export async function addCompanyAction(prev: AddState, formData: FormData): Promise<AddState> {
  const code = text(formData.get("code"));
  const query = code ? prev.query : text(formData.get("query"));
  const state: AddState = { query, error: null, added: null, found: [] };
  if (!code && !query) return { ...state, error: "証券コードか会社名を入れてください" };
  const supabase = await createClient();
  let company = code ? prev.found.find((c) => c.code === code) : undefined;
  if (!company) {
    let found: Company[];
    try {
      found = await searchCompanies(supabase, code || query);
    } catch {
      return { ...state, error: "会社を探せませんでした。時間をおいてもう一度試してください" };
    }
    if (found.length === 0) {
      return { ...state, error: `「${query}」に当てはまる上場会社が見つかりません。証券コードでも試してください` };
    }
    if (found.length > 1) return { ...state, found };
    company = found[0];
  }
  const saved = await addCompany(supabase, company.code);
  if (!saved.ok) return { ...state, error: `${stockLabel(company.name, company.code)}を${saved.error}`, found: prev.found };
  revalidatePath("/candidates");
  return { ...state, query: "", added: company };
}

/** 足した会社を一覧から外す。 */
export async function removeCompanyAction(formData: FormData): Promise<void> {
  const supabase = await createClient();
  const r = await removeCompany(supabase, text(formData.get("code")));
  if (!r.ok) throw new Error(r.error);
  revalidatePath("/candidates");
}
