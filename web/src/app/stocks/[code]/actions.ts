"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { saveReport } from "@/lib/analysis/store";
import { parseHypothesisDraft } from "@/lib/hypotheses/conditions";
import { createClient } from "@/lib/supabase/server";

export type ReportValues = { framework: string; verdict: string; body: string; hypothesisId: string };

/** seq は送信のたびに増やし、入力欄を作り直す合図にする。失敗したときは values で入力を戻す。 */
export type ReportFormState = {
  seq: number;
  error: string | null;
  saved: boolean;
  values: ReportValues | null;
};

function text(v: FormDataEntryValue | null): string {
  return typeof v === "string" ? v : "";
}

/** 貼り戻した AI 分析レポートを保存する。回答に仮説の案があれば、確認の画面へ進む。 */
export async function saveReportAction(
  prev: ReportFormState,
  formData: FormData,
): Promise<ReportFormState> {
  const code = text(formData.get("code"));
  const values: ReportValues = {
    framework: text(formData.get("framework")),
    verdict: text(formData.get("verdict")),
    body: text(formData.get("body")),
    hypothesisId: text(formData.get("hypothesisId")),
  };
  const supabase = await createClient();
  const r = await saveReport(supabase, { code, ...values });
  if (!r.ok) return { seq: prev.seq + 1, error: r.error, saved: false, values };
  revalidatePath(`/stocks/${encodeURIComponent(code)}`);
  if (values.verdict === "buy_now" && !values.hypothesisId && parseHypothesisDraft(values.body)) {
    redirect(`/hypotheses/new?code=${encodeURIComponent(code)}&report=${r.id}`);
  }
  return { seq: prev.seq + 1, error: null, saved: true, values: null };
}
