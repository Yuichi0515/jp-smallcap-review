import Link from "next/link";
import { notFound } from "next/navigation";
import {
  formatOku,
  formatPercent,
  formatYen,
  type HypothesisCheck,
  loadHypothesisChecks,
  VERDICT_LABELS,
} from "@/lib/hypotheses/checks";
import { CONDITION_TEXTS, formatCheck } from "@/lib/hypotheses/conditions";
import { loadHypothesis } from "@/lib/hypotheses/detail";
import { loadGrowthCheck } from "@/lib/hypotheses/growth";
import { STATUS_LABELS } from "@/lib/hypotheses/load";
import { loadPriceChange } from "@/lib/hypotheses/price";
import { formatPrice, formatQty } from "@/lib/home/format";
import { loadHypothesisPlan } from "@/lib/home/load";
import { calcPlan } from "@/lib/plan/calc";
import { loadBuyPlanDraft, loadClose, loadPlanSteps } from "@/lib/plan/draft";
import { loadAvgVolume, loadHoldings } from "@/lib/plan/store";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";
import { PriceRuler } from "../../price-figure";
import list from "../hypotheses.module.css";
import { BuyPlanForm, PlanSteps } from "./buy-plan-form";
import { GrowthForm } from "./growth-form";
import { PlanForm } from "./plan-form";
import styles from "./detail.module.css";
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

  const [holdings, avgVol, checks, growth, price, plan, draft, close, steps] = await Promise.all([
    loadHoldings(supabase),
    loadAvgVolume(supabase, h.code),
    loadHypothesisChecks(supabase, h.id),
    loadGrowthCheck(supabase, h.id),
    // 株価が読めなくても、ほかの内容は出す。
    loadPriceChange(supabase, h.code, h.createdDate).catch(() => null),
    loadHypothesisPlan(supabase, h.id),
    // 計画の案や段階が読めなくても、ほかの内容は出す。
    loadBuyPlanDraft(supabase, h.id).catch(() => null),
    loadClose(supabase, h.code).catch(() => null),
    loadPlanSteps(supabase, h.id).catch(() => []),
  ]);
  const c = h.conditions;
  const [latest, ...older] = checks;
  const loss = plan?.row.entry && plan.row.stop && plan.row.profit.qty !== null
    ? (plan.row.entry - plan.row.stop) * plan.row.profit.qty
    : null;

  return (
    <main>
      <header className={styles.header}>
        <div>
          <span>
            {STATUS_LABELS[h.status]}、{h.createdDate} に作成
          </span>
          <h1>{stockLabel(h.name, h.code)}</h1>
        </div>
        <div className={styles.change}>
          <strong className={(price?.rate ?? 0) < 0 ? list.loss : list.gain}>
            {formatPercent(price?.rate ?? null)}
          </strong>
          <span>作成からの株価</span>
        </div>
        <Link className={styles.button} href={`/stocks/${encodeURIComponent(h.code)}`}>
          銘柄を見る
        </Link>
      </header>

      <h2>なぜ有望か</h2>
      <p className={styles.body}>{h.body}</p>
      {CONDITION_TEXTS.map(([key, label]) => {
        const checks =
          key === "win_condition" ? c.win_checks : key === "lose_condition" ? c.lose_checks : [];
        if (!c[key] && checks.length === 0) return null;
        return (
          <section key={key}>
            <h2>{label}</h2>
            {c[key] ? <p className={styles.body}>{c[key]}</p> : null}
            {checks.length > 0 ? <p>数字の条件: {checks.map(formatCheck).join("、")}</p> : null}
          </section>
        );
      })}
      {c.judge_on ? (
        <>
          <h2>いつ結果を判断するか</h2>
          <p>{c.judge_on}</p>
        </>
      ) : null}

      <h2>決算と比べた結果</h2>
      {latest ? <Check c={latest} /> : <p>まだ決算は出ていません</p>}
      {older.length > 0 ? (
        <details>
          <summary>前の決算 {older.length} 件を見る</summary>
          {older.map((c) => (
            <Check key={c.id} c={c} />
          ))}
        </details>
      ) : null}

      <h2>売買の計画{plan && !plan.holding ? "（まだ買っていません）" : ""}</h2>
      {plan ? (
        <>
          <PriceRuler holding={plan.row} big />
          <dl className={styles.facts}>
            <Fact label="株数" value={formatQty(plan.row.profit.qty)} />
            <Fact label="使う金額" value={formatPrice(Math.round(plan.row.amount))} />
            <Fact label="損切りしたときの損失" value={formatPrice(loss === null ? null : Math.round(loss))} />
          </dl>
          {steps.length > 0 ? <PlanSteps id={h.id} steps={steps} /> : null}
        </>
      ) : null}
      {draft && close && !plan?.holding ? (
        <details open={!plan}>
          <summary>{plan ? "AI の案から計画を立て直す" : "AI の購入計画の案を確認する"}</summary>
          <BuyPlanForm
            id={h.id}
            draft={draft}
            budget={calcPlan({ entry: close, holdings, avgVol: null, target: null }).budget}
            close={close}
          />
        </details>
      ) : null}
      <details open={!plan && !draft}>
        <summary>{plan ? "新しい計画を立てる" : "計画を立てる"}</summary>
        <PlanForm id={h.id} holdings={holdings} avgVol={avgVol} />
      </details>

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

      <StatusForm id={h.id} status={h.status} />
    </main>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <strong>{value}</strong>
        <small>{note}</small>
      </dd>
    </div>
  );
}

/** 決算 1 回分の検証。 */
function Check({ c }: { c: HypothesisCheck }) {
  return (
    <>
      <p>
        <span className={c.verdict === "warning" ? list.warning : list.onTrack}>{VERDICT_LABELS[c.verdict]}</span>{" "}
        {c.disclosedDate} の決算{c.reasons.length > 0 ? `：${c.reasons.join("、")}` : ""}
      </p>
      <dl className={styles.facts}>
        <Fact label="営業利益の伸び" value={formatPercent(c.opGrowth)} />
        <Fact label="売上の伸び" value={formatPercent(c.salesGrowth)} />
        <Fact label="営業利益の会社予想" value={formatOku(c.forecastOpNow)} note={`前は ${formatOku(c.forecastOpBefore)}`} />
        <Fact label="株価" value={formatYen(c.priceNow)} note={`作成時は ${formatYen(c.priceStart)}`} />
      </dl>
    </>
  );
}
