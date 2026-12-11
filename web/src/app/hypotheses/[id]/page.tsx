import Link from "next/link";
import { notFound } from "next/navigation";
import { loadHypothesis } from "@/lib/hypotheses/detail";
import { HYPOTHESIS_STATUSES, STATUS_LABELS } from "@/lib/hypotheses/load";
import { loadAvgVolume, loadHoldings } from "@/lib/plan/store";
import { createClient } from "@/lib/supabase/server";
import { PlanForm } from "./plan-form";
import { StatusForm } from "./status-form";

/** 仮説の詳細。他のユーザーの仮説や存在しない id は 404。 */
export default async function HypothesisDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const h = await loadHypothesis(supabase, id);
  if (!h) notFound();

  const [holdings, avgVol] = await Promise.all([
    loadHoldings(supabase),
    loadAvgVolume(supabase, h.code),
  ]);
  const options = HYPOTHESIS_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }));

  return (
    <main>
      <p>
        <Link href="/hypotheses">← 仮説の一覧</Link>
      </p>
      <h1>仮説</h1>
      <dl>
        <dt>銘柄</dt>
        <dd>
          <Link href={`/stocks/${encodeURIComponent(h.code)}`}>
            {h.name ?? "-"}（{h.code}）
          </Link>
        </dd>
        <dt>状態</dt>
        <dd>{STATUS_LABELS[h.status]}</dd>
        <dt>作成日</dt>
        <dd>{h.createdDate}</dd>
        <dt>本文</dt>
        <dd style={{ whiteSpace: "pre-wrap" }}>{h.body}</dd>
      </dl>
      <StatusForm id={h.id} status={h.status} options={options} />
      <PlanForm id={h.id} holdings={holdings} avgVol={avgVol} />
    </main>
  );
}
