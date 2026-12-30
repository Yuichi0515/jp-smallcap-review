"use client";

import { useActionState, useState } from "react";
import { calcPlan, type Holding, PLAN_DEFAULTS } from "@/lib/plan/calc";
import { type HypothesisFormState, savePlanAction } from "../actions";
import styles from "./detail.module.css";

const initial: HypothesisFormState = { error: null };

const yen = (n: number) => `${Math.round(n).toLocaleString("ja-JP")} 円`;

/** 売買計画の入力と計算結果。保有が上限のときは保存ボタンを出さない。 */
export function PlanForm({
  id,
  holdings,
  avgVol,
}: {
  id: string;
  holdings: Holding[];
  avgVol: number | null;
}) {
  const [state, action, pending] = useActionState(savePlanAction, initial);
  const [entry, setEntry] = useState("");
  const [target, setTarget] = useState("");

  const e = Number(entry);
  const t = target.trim() === "" ? null : Number(target);
  const valid = entry.trim() !== "" && Number.isFinite(e) && e > 0;
  const targetOk = t === null || (Number.isFinite(t) && t > 0);
  const plan = valid && targetOk ? calcPlan({ entry: e, holdings, avgVol, target: t }) : null;
  const full = holdings.length >= PLAN_DEFAULTS.maxPositions;

  return (
    <section>
      <form action={action} className={styles.plan}>
        <input type="hidden" name="id" value={id} />
        <label>
          想定エントリー価格
          <input
            name="entry"
            type="number"
            min="0"
            step="any"
            value={entry}
            onChange={(ev) => setEntry(ev.target.value)}
            required
          />
        </label>{" "}
        <label>
          目標価格（任意）
          <input
            name="target"
            type="number"
            min="0"
            step="any"
            value={target}
            onChange={(ev) => setTarget(ev.target.value)}
          />
        </label>
        {plan ? (
          <dl className={styles.preview}>
            <dt>株数</dt>
            <dd>{plan.qty.toLocaleString("ja-JP")} 株</dd>
            <dt>損切りライン</dt>
            <dd>{yen(plan.stopPrice)}</dd>
            <dt>金額</dt>
            <dd>{yen(plan.amount)}</dd>
            <dt>リスク額</dt>
            <dd>{yen(plan.riskYen)}</dd>
            <dt>出来高比（直近 20 日平均）</dt>
            <dd>{plan.volumeRatio === null ? "-" : `${(plan.volumeRatio * 100).toFixed(2)}%`}</dd>
            {plan.targetReturn !== null ? (
              <>
                <dt>目標までのリターン</dt>
                <dd>{(plan.targetReturn * 100).toFixed(1)}%</dd>
              </>
            ) : null}
          </dl>
        ) : null}
        {plan?.oddLot ? (
          <p>
            単元未満株になります。注文方法（成行不可の場合がある）と約定のタイミング（板に出ず、約定が日に 1
            回などの場合がある）に制約があります。
          </p>
        ) : null}
        {full ? (
          <p role="alert">同時保有の上限です。先に手仕舞う銘柄を選んでください</p>
        ) : (
          <button type="submit" disabled={pending}>
            計画を保存
          </button>
        )}
        {state.error ? <p role="alert">{state.error}</p> : null}
      </form>
    </section>
  );
}
