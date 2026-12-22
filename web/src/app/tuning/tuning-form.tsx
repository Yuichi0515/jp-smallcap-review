"use client";

import { useActionState } from "react";
import type { Strategy } from "@/lib/candidates/load";
import { DEFAULT_PARAMS, type ScreeningParams } from "@/lib/screening/rules";
import { NUM_SPECS } from "@/lib/tuning/validate";
import type { BacktestPeriods } from "@/lib/backtest/request";
import { activateTuning, runBacktest, saveTuning, type TuningFormState } from "./actions";

const INITIAL: TuningFormState = { errors: {}, message: null };
const NOTE_MAX = 200;

const LABELS: Record<string, string> = {
  "universe.max_market_cap": "時価総額の上限（円）",
  "universe.min_close": "終値の下限（円）",
  "universe.min_avg_turnover_20d": "20日平均売買代金の下限（円）",
  "universe.min_price_days": "日足の本数の下限",
  "kiyohara.min_net_cash_ratio": "ネットキャッシュ比率の下限",
  "kiyohara.top_n": "候補数 N",
  "endo.min_sales_growth": "売上成長率の下限",
  "endo.min_op_growth": "営業利益成長率の下限",
  "endo.top_n": "候補数 N",
};

/** 版を複製して編集するフォーム。初期値は元の版の params。 */
export function TuningForm({
  strategy,
  baseId,
  baseVersion,
  params,
}: {
  strategy: Strategy;
  baseId: string;
  baseVersion: number;
  params: ScreeningParams;
}) {
  const [state, action, pending] = useActionState(saveTuning, INITIAL);
  const keys = Object.keys(NUM_SPECS).filter(
    (k) => k.startsWith("universe.") || k.startsWith(`${strategy}.`),
  );
  const value = (key: string) => {
    const [section, name] = key.split(".");
    return String((params as unknown as Record<string, Record<string, unknown>>)[section][name]);
  };

  return (
    <form action={action}>
      <h2>v{baseVersion} を複製して編集</h2>
      <input type="hidden" name="strategy" value={strategy} />
      <input type="hidden" name="base_id" value={baseId} />
      {keys.map((key) => (
        <p key={key}>
          <label>
            {LABELS[key]}: <input name={key} defaultValue={value(key)} inputMode="decimal" />
          </label>
          {state.errors[key] && <span role="alert"> {state.errors[key]}</span>}
        </p>
      ))}
      <fieldset>
        <legend>市場</legend>
        {DEFAULT_PARAMS.universe.markets.map((m) => (
          <label key={m} style={{ marginRight: "1rem" }}>
            <input
              type="checkbox"
              name="universe.markets"
              value={m}
              defaultChecked={params.universe.markets.includes(m)}
            />
            {m}
          </label>
        ))}
        {state.errors["universe.markets"] && <span role="alert"> {state.errors["universe.markets"]}</span>}
      </fieldset>
      {strategy === "endo" && (
        <p>
          <label>
            <input
              type="checkbox"
              name="endo.exclude_overheated"
              defaultChecked={params.endo.exclude_overheated}
            />
            過熱の銘柄を除く
          </label>
        </p>
      )}
      <p>
        <label>
          メモ: <input name="note" maxLength={NOTE_MAX} />
        </label>
      </p>
      <button type="submit" disabled={pending}>保存</button>
      {state.message && <p role="alert">{state.message}</p>}
    </form>
  );
}

/** 選んだ版の過去検証を依頼するフォーム。期間の初期値は呼び出し側が渡す。 */
export function BacktestForm({
  conditionId,
  periods,
}: {
  conditionId: string;
  periods: BacktestPeriods | null;
}) {
  const [state, action, pending] = useActionState(runBacktest, INITIAL);
  if (!periods) return <p>指標のデータがないため、過去検証を依頼できません</p>;
  return (
    <form action={action}>
      <input type="hidden" name="condition_id" value={conditionId} />
      <p>
        <label>
          調整用の開始日: <input name="train_from" defaultValue={periods.trainFrom} />
        </label>{" "}
        <label>
          終了日: <input name="train_to" defaultValue={periods.trainTo} />
        </label>
      </p>
      <p>
        <label>
          確認用の開始日: <input name="test_from" defaultValue={periods.testFrom} />
        </label>{" "}
        <label>
          終了日: <input name="test_to" defaultValue={periods.testTo} />
        </label>
      </p>
      <button type="submit" disabled={pending}>過去検証を実行</button>
      {state.message && <p role="alert">{state.message}</p>}
    </form>
  );
}

/** 選んだ版を有効にするボタン。 */
export function ActivateButton({ strategy, id }: { strategy: Strategy; id: string }) {
  const [state, action, pending] = useActionState(activateTuning, INITIAL);
  return (
    <form action={action}>
      <input type="hidden" name="strategy" value={strategy} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending}>有効にする</button>
      {state.message && <span role="alert"> {state.message}</span>}
    </form>
  );
}
