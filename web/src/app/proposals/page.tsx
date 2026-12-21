import Link from "next/link";
import { loadProposals } from "@/lib/proposals/store";
import { createClient } from "@/lib/supabase/server";
import { DecisionForm, ProposalForm } from "./proposal-forms";

const TARGET = { screening: "条件", analysis: "分析テンプレート" } as const;
const STATUS = { proposed: "検討中", adopted: "採用", rejected: "見送り" } as const;

/** 月次の改善提案。AI の案を貼り戻し、採用か見送りを理由と一緒に残す。 */
export default async function ProposalsPage() {
  const supabase = await createClient();
  const proposals = await loadProposals(supabase);
  const month = new Date().toISOString().slice(0, 7);

  return (
    <main>
      <h1>改善提案</h1>
      <h2>改善案を貼り戻す</h2>
      <ProposalForm month={month} />

      <h2>提案の一覧</h2>
      {proposals.length === 0 ? <p>ありません</p> : null}
      {proposals.map((p) => (
        <section key={p.id}>
          <h3>
            {p.periodMonth ?? "月なし"} / {TARGET[p.target]} / {STATUS[p.status]}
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
