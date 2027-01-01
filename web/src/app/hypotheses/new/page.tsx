import { notFound, redirect } from "next/navigation";
import { loadReportDraft } from "@/lib/hypotheses/conditions";
import { createClient } from "@/lib/supabase/server";
import { HypothesisForm } from "./hypothesis-form";

/** 仮説の作成。存在しない（または指定のない）銘柄コードは 404。 */
export default async function NewHypothesisPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[]; report?: string | string[] }>;
}) {
  const { code: raw, report: reportId } = await searchParams;
  const code = typeof raw === "string" ? raw.trim() : "";
  if (!code) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("stocks")
    .select("code, name")
    .eq("code", code)
    .limit(1);
  if (error) throw new Error(`銘柄を読めませんでした: ${error.message}`);
  const stock = (data as { code: string; name: string }[] | null)?.[0];
  if (!stock) notFound();
  const report = await loadReportDraft(supabase, reportId, stock.code);
  if (report?.hypothesisId) redirect(`/hypotheses/${report.hypothesisId}`);

  return (
    <main>
      <h1>
        仮説を立てる: {stock.name}（{stock.code}）
      </h1>
      {report?.draft ? <p>分析の回答から AI の案を入れました。確かめて、直してから保存してください。</p> : null}
      <HypothesisForm code={stock.code} reportId={report?.reportId ?? null} draft={report?.draft ?? null} />
    </main>
  );
}
