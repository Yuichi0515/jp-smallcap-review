"use client";

import { startTransition, useActionState, useState } from "react";
import { PLAN_DEFAULTS } from "@/lib/plan/calc";
import { type BuyPlanDraft, type PlanStepRow, readBuyPlan } from "@/lib/plan/draft";
import { calcSteps, PROMISING_CRITERIA, type SkipReason, type StepWhen, unmetPromising } from "@/lib/plan/steps";
import { type HypothesisFormState, saveBuyPlanAction, updatePlanStepAction } from "../actions";
import styles from "./detail.module.css";

const initial: HypothesisFormState = { error: null };
const yen = (n: number) => `${Math.round(n).toLocaleString("ja-JP")} 円`;

const SKIP_LABELS: Record<SkipReason, string> = {
  over_max: "買わない（今の株価が上限より高い）",
  below_stop: "買わない（損切りラインより安い）",
  too_small: "買えない（1 株分のお金に足りない）",
};

/** 段階の条件と注文の方法。例:「終値が 900 円以下になったら、翌朝に成行」 */
export function stepText(when: StepWhen, price: number, order: "limit" | "market"): string {
  if (when === "now") return "すぐに成行";
  if (when === "after_earnings") return `決算を確かめた後、${yen(price)}以下なら成行`;
  return order === "limit" ? `${yen(price)}の指値` : `終値が ${yen(price)}以下になったら、翌朝に成行`;
}

/** 保存した計画の、これから買う段階。買ったか、取りやめたら、買いどきの通知は止まる。 */
export function PlanSteps({ id, steps }: { id: string; steps: PlanStepRow[] }) {
  const [state, action, pending] = useActionState(updatePlanStepAction, initial);
  return (
    <ol>
      {steps.map((s) => (
        <li key={s.id}>
          {stepText(s.when_kind, s.price, s.order_kind)}、{s.qty.toLocaleString("ja-JP")} 株（{s.valid_until} まで）
          <form action={action} className={styles.buttons}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="step" value={s.id} />
            <button type="submit" name="status" value="done" disabled={pending}>
              買った
            </button>
            <button type="submit" name="status" value="cancelled" disabled={pending}>
              取りやめる
            </button>
          </form>
        </li>
      ))}
      {state.error ? <li role="alert">{state.error}</li> : null}
    </ol>
  );
}

type Fields = { maxPrice: string; stop: string; target: string };
const str = (n: number | null) => (n === null ? "" : String(n));

/** 分析の回答にあった購入計画の確認。値を直すと、株数と損失をその場で計算し直す。 */
export function BuyPlanForm({
  id,
  draft,
  budget,
  close,
}: {
  id: string;
  draft: BuyPlanDraft;
  budget: number;
  close: number;
}) {
  const [state, action, pending] = useActionState(saveBuyPlanAction, initial);
  const [f, setF] = useState<Fields>({
    maxPrice: str(draft.maxPrice),
    stop: str(draft.stop),
    target: str(draft.target),
  });
  const [steps, setSteps] = useState(
    draft.steps.map((s) => ({ ...s, price: str(s.price), ratio: String(Math.round(s.ratio * 100)) })),
  );
  const setStep = (i: number, v: { price?: string; ratio?: string }) =>
    setSteps(steps.map((s, j) => (j === i ? { ...s, ...v } : s)));

  const input = readBuyPlan({
    ...f,
    confidence: draft.confidence,
    steps: steps.filter((s) => Number(s.ratio) > 0).map((s) => ({ ...s, ratio: Number(s.ratio) / 100 })),
  });
  const plan = input ? calcSteps({ ...input, budget, close }) : null;
  const unmet = plan ? unmetPromising(draft.confidence, plan.rewardRisk) : [];
  const number = (label: string, value: string, onChange: (v: string) => void) => (
    <label>
      {label}
      <input type="number" min="0" step="any" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );

  return (
    <form
      className={styles.plan}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData();
        data.set("id", id);
        data.set("plan", JSON.stringify(input));
        startTransition(() => action(data));
      }}
    >
      <p>
        今の終値は {yen(close)}、使えるお金は {yen(budget)}です。値を直すと、株数を計算し直します。
      </p>
      {number("買ってよい上限（円）", f.maxPrice, (v) => setF({ ...f, maxPrice: v }))}
      {number("目標価格（円）", f.target, (v) => setF({ ...f, target: v }))}
      {number("損切り（円）", f.stop, (v) => setF({ ...f, stop: v }))}
      {steps.map((s, i) => (
        <fieldset key={i} className={styles.step}>
          <legend>{i + 1} 回目</legend>
          {s.when === "price_below" ? number("買う値段（円）", s.price, (v) => setStep(i, { price: v })) : null}
          {number("使う割合（%、0 なら買わない）", s.ratio, (v) => setStep(i, { ratio: v }))}
        </fieldset>
      ))}

      {plan ? (
        <>
          <ol>
            {plan.steps.map((s, i) => (
              <li key={i}>
                {s.skip
                  ? SKIP_LABELS[s.skip]
                  : `${stepText(s.when, s.price, s.order)}、${s.qty.toLocaleString("ja-JP")} 株、${yen(s.amount)}`}
              </li>
            ))}
          </ol>
          {plan.avgPrice !== null && plan.stopPrice !== null ? (
            <p>
              すべて買うと {plan.qty.toLocaleString("ja-JP")} 株、{yen(plan.amount)}。平均 {yen(plan.avgPrice)}、損切りは{" "}
              {yen(plan.stopPrice)}、損切りしたときの損失は <strong>{yen(plan.lossYen)}</strong>（資金の{" "}
              {(plan.lossOfCapital * 100).toFixed(1)}%）です。
            </p>
          ) : null}
          {unmet.includes("confidence") ? (
            <p>注意: AI の確信度が {PROMISING_CRITERIA.minConfidence} 未満です。</p>
          ) : null}
          {unmet.includes("reward_risk") ? (
            <p>注意: 目標までの値上がり幅が、値下がり幅の {PROMISING_CRITERIA.minRewardRisk} 倍に届きません。</p>
          ) : null}
        </>
      ) : (
        <p>値段と割合を正しく入れると、株数が出ます。</p>
      )}
      {state.error ? <p role="alert">{state.error}</p> : null}
      <button type="submit" disabled={pending || !plan || plan.qty === 0}>
        この計画で進める
      </button>
      <p>注文は自動では出ません。上限は {PLAN_DEFAULTS.maxPositions} 銘柄までです。</p>
    </form>
  );
}
