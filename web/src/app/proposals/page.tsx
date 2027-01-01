import Link from "next/link";
import { CopyButton } from "@/app/reviews/review-forms";
import { STATUS_LABEL, TARGET_LABEL } from "@/lib/proposals/labels";
import { loadMonthlySummaryInput } from "@/lib/proposals/summary-data";
import { buildMonthlySummary, candidateReturn, defaultMonth, isMonth } from "@/lib/proposals/summary";
import { loadProposals } from "@/lib/proposals/store";
import { createClient } from "@/lib/supabase/server";
import { DecisionForm, ProposalForm } from "./proposal-forms";

/** 月次の改善提案。月の集計をコピーし、AI の案を貼り戻して、採用か見送りを理由と一緒に残す。 */
export default async function ProposalsPage({
  searchParams,
}: {
  searchParams?: Promise<{ month?: string | string[] }>;
}) {
  const supabase = await createClient();
  const now = new Date();
  const param = (await searchParams)?.month;
  const selected = isMonth(param) ? param : defaultMonth(now);
  const [proposals, summaryInput] = await Promise.all([
    loadProposals(supabase),
    loadMonthlySummaryInput(supabase, selected),
  ]);
  const summary = buildMonthlySummary(summaryInput);
  const waiting = summaryInput.candidates.filter((c) => candidateReturn(c) === null).length;

  return (
    <main>
      <h1>改善提案</h1>

      <h2>月の集計をコピーする</h2>
      <form method="get">
        <label>
          月 <input type="month" name="month" defaultValue={selected} required />
        </label>{" "}
        <button type="submit">表示</button>
      </form>
      {waiting > 0 ? (
        <p>
          候補 {summaryInput.candidates.length} 件のうち {waiting} 件は、20 営業日後の株価がまだ無く、成績に入っていません。
        </p>
      ) : null}
      <p>
        <CopyButton text={summary} />
      </p>
      <pre style={{ whiteSpace: "pre-wrap" }}>{summary}</pre>

      <h2>改善案を貼り戻す</h2>
      <ProposalForm key={selected} month={selected} />

      <h2>提案の一覧</h2>
      {proposals.length === 0 ? <p>ありません</p> : null}
      {proposals.map((p) => (
        <section key={p.id}>
          <h3>
            {p.periodMonth ?? "月なし"} / {TARGET_LABEL[p.target]} / {STATUS_LABEL[p.status]}
          </h3>
          <p style={{ whiteSpace: "pre-wrap" }}>{p.body}</p>
          {p.decisionNote ? <p style={{ whiteSpace: "pre-wrap" }}>理由: {p.decisionNote}</p> : null}
          {p.status === "proposed" ? <DecisionForm id={p.id} /> : null}
          {p.status === "adopted" && p.target === "screening" ? (
            <p>
              <Link href="/tuning">条件チューニングで新しい版を作る</Link>
            </p>
          ) : null}
        </section>
      ))}
    </main>
  );
}
