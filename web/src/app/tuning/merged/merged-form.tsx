"use client";

import { useActionState } from "react";
import { DEFAULT_PARAMS } from "@/lib/screening/rules";
import { MODES, type MergedParams } from "@/lib/screening/merged";
import { activateMergedTuning, saveMergedTuning } from "./actions";
import type { TuningFormState } from "../actions";

const INITIAL: TuningFormState = { errors: {}, message: null };
const NOTE_MAX = 200;

const MODE_LABELS: Record<string, string> = {
  penalty: "減点",
  required: "必須",
  off: "使わない",
};

const UNIVERSE_LABELS: Record<string, string> = {
  max_market_cap: "時価総額の上限（円）",
  min_close: "終値の下限（円）",
  min_avg_turnover_20d: "20日平均売買代金の下限（円）",
  min_price_days: "日足の本数の下限",
};

const CONDITION_LABELS: Record<string, string> = {
  net_cash_ratio: "ネットキャッシュ比率",
  growth_rate: "売上成長率",
  op_growth: "営業利益成長率",
  per: "PER",
  burning_cash: "現金を使い続けている",
  op_loss_streak: "営業赤字の連続",
  overheated: "過熱",
};

/** 比率のしきい値は小数で入力するため、意味が分かるように 0.1 = 10% の形を添える。 */
const MIN_LABELS: Record<string, string> = {
  net_cash_ratio: "ネットキャッシュ比率の下限（0.1 = 10%）",
  growth_rate: "売上成長率の下限（0.1 = 10%）",
  op_growth: "営業利益成長率の下限（0.1 = 10%）",
};

const FUTURE_LABELS: Record<string, string> = {
  listed_years: "上場からの年数",
  founder_active: "創業者が現役",
  owner_ratio: "経営陣の持株比率",
  uptrend: "上昇トレンド",
  average_age: "従業員の平均年齢",
};

const FUTURE_FIELD_LABELS: Record<string, Record<string, string>> = {
  listed_years: { max: "上場からの年数の上限（年）" },
  owner_ratio: { min: "経営陣の持株比率の下限（0.1 = 10%）" },
  uptrend: { min_position_52w: "52週レンジ内の位置の下限（0.5 = 中央）" },
  average_age: { max: "平均年齢の上限（歳）" },
};

const WEIGHT_LABELS: Record<string, string> = {
  cash_adjusted_per: "ネットキャッシュ調整後 PER の重み",
  future_score: "将来性の重み",
  growth_rate: "売上成長率の重み",
  op_growth: "営業利益成長率の重み",
  net_cash_ratio: "ネットキャッシュ比率の重み",
};

function Field({
  name,
  label,
  value,
  error,
}: {
  name: string;
  label: string;
  value: unknown;
  error?: string;
}) {
  return (
    <p>
      <label>
        {label}: <input name={name} defaultValue={String(value)} inputMode="decimal" />
      </label>
      {error && <span role="alert"> {error}</span>}
    </p>
  );
}

/** 条件の版を複製して編集するフォーム。版が無いときは初期値で v1 を作る（baseId は空）。 */
export function MergedForm({
  baseId,
  baseVersion,
  params,
}: {
  baseId: string;
  baseVersion: number | null;
  params: MergedParams;
}) {
  const [state, action, pending] = useActionState(saveMergedTuning, INITIAL);
  const err = state.errors;
  const { universe, merged } = params;

  return (
    <form action={action}>
      <h2>{baseVersion === null ? "最初の版（v1）を作る" : `v${baseVersion} を複製して編集`}</h2>
      <input type="hidden" name="base_id" value={baseId} />
      <fieldset>
        <legend>ユニバース</legend>
        {Object.entries(UNIVERSE_LABELS).map(([name, label]) => (
          <Field
            key={name}
            name={`universe.${name}`}
            label={label}
            value={(universe as unknown as Record<string, unknown>)[name]}
            error={err[`universe.${name}`]}
          />
        ))}
        <fieldset>
          <legend>市場</legend>
          {DEFAULT_PARAMS.universe.markets.map((m) => (
            <label key={m} style={{ marginRight: "1rem" }}>
              <input
                type="checkbox"
                name="universe.markets"
                value={m}
                defaultChecked={universe.markets.includes(m)}
              />
              {m}
            </label>
          ))}
          {err["universe.markets"] && <span role="alert"> {err["universe.markets"]}</span>}
        </fieldset>
      </fieldset>
      <fieldset>
        <legend>条件の扱い</legend>
        {Object.entries(merged.conditions).map(([name, cond]) => (
          <div key={name}>
            <h3>{CONDITION_LABELS[name] ?? name}</h3>
            <p>
              <label>
                扱い:{" "}
                <select name={`conditions.${name}.mode`} defaultValue={cond.mode}>
                  {MODES.map((m) => (
                    <option key={m} value={m}>
                      {MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
              {err[`conditions.${name}.mode`] && (
                <span role="alert"> {err[`conditions.${name}.mode`]}</span>
              )}
            </p>
            {cond.min !== undefined && (
              <Field
                name={`conditions.${name}.min`}
                label={MIN_LABELS[name] ?? `${CONDITION_LABELS[name] ?? name}の下限`}
                value={cond.min}
                error={err[`conditions.${name}.min`]}
              />
            )}
            <Field
              name={`conditions.${name}.penalty`}
              label={`${CONDITION_LABELS[name] ?? name}の減点`}
              value={cond.penalty}
              error={err[`conditions.${name}.penalty`]}
            />
          </div>
        ))}
      </fieldset>
      <fieldset>
        <legend>将来性の配点</legend>
        {Object.entries(merged.future).map(([name, item]) => (
          <div key={name}>
            <h3>{FUTURE_LABELS[name] ?? name}</h3>
            <Field
              name={`future.${name}.points`}
              label={`${FUTURE_LABELS[name] ?? name}の配点`}
              value={item.points}
              error={err[`future.${name}.points`]}
            />
            {Object.entries(FUTURE_FIELD_LABELS[name] ?? {}).map(([field, label]) => {
              const v = (item as Record<string, number | undefined>)[field];
              return v === undefined ? null : (
                <Field
                  key={field}
                  name={`future.${name}.${field}`}
                  label={label}
                  value={v}
                  error={err[`future.${name}.${field}`]}
                />
              );
            })}
          </div>
        ))}
      </fieldset>
      <fieldset>
        <legend>重みと候補数</legend>
        {Object.entries(merged.weights).map(([name, w]) => (
          <Field
            key={name}
            name={`weights.${name}`}
            label={WEIGHT_LABELS[name] ?? name}
            value={w}
            error={err[`weights.${name}`]}
          />
        ))}
        {err["weights"] && <p role="alert">{err["weights"]}</p>}
        <Field name="top_n" label="候補数 N" value={merged.top_n} error={err["top_n"]} />
      </fieldset>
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

/** 選んだ版を有効にするボタン。 */
export function MergedActivateButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState(activateMergedTuning, INITIAL);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending}>有効にする</button>
      {state.message && <span role="alert"> {state.message}</span>}
    </form>
  );
}
