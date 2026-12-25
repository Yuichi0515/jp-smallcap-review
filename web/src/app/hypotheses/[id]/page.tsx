import Link from "next/link";
import { notFound } from "next/navigation";
import {
  formatOku,
  formatPercent,
  formatYen,
  loadHypothesisChecks,
  VERDICT_LABELS,
} from "@/lib/hypotheses/checks";
import { loadHypothesis } from "@/lib/hypotheses/detail";
import { loadGrowthCheck } from "@/lib/hypotheses/growth";
import { HYPOTHESIS_STATUSES, STATUS_LABELS } from "@/lib/hypotheses/load";
import { loadAvgVolume, loadHoldings } from "@/lib/plan/store";
import { createClient } from "@/lib/supabase/server";
import { GrowthForm } from "./growth-form";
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

  const [holdings, avgVol, checks, growth] = await Promise.all([
    loadHoldings(supabase),
    loadAvgVolume(supabase, h.code),
    loadHypothesisChecks(supabase, h.id),
    loadGrowthCheck(supabase, h.id),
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
      <section>
        <h2>決算後の検証</h2>
        {checks.length === 0 ? (
          <p>まだ決算は出ていません</p>
        ) : (
          <ul>
            {checks.map((c) => (
              <li key={c.id}>
                <p>
                  {c.disclosedDate}　{VERDICT_LABELS[c.verdict]}
                  {c.reasons.length > 0 ? `：${c.reasons.join("、")}` : ""}
                </p>
                <p>
                  営業利益の伸び {formatPercent(c.opGrowth)}／売上の伸び{" "}
                  {formatPercent(c.salesGrowth)}
                </p>
                <p>
                  会社予想の営業利益 {formatOku(c.forecastOpBefore)} → {formatOku(c.forecastOpNow)}
                </p>
                <p>
                  株価 {formatYen(c.priceStart)} → {formatYen(c.priceNow)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2>将来性の確認</h2>
        {growth.ok ? (
          <GrowthForm
            key={`${growth.check.graduates}-${growth.check.product}-${growth.check.note}`}
            id={h.id}
            check={growth.check}
          />
        ) : (
          <p>{growth.error}</p>
        )}
      </section>
      <StatusForm id={h.id} status={h.status} options={options} />
      <PlanForm id={h.id} holdings={holdings} avgVol={avgVol} />
    </main>
  );
}
