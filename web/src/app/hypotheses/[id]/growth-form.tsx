"use client";

import { useActionState } from "react";
import {
  GROWTH_ANSWER_LABELS,
  GROWTH_ANSWERS,
  GROWTH_NOTE_MAX_LENGTH,
  type GrowthCheck,
  isBothNo,
} from "@/lib/hypotheses/growth";
import { type HypothesisFormState, saveGrowthCheckAction } from "../actions";

const initial: HypothesisFormState = { error: null };

function AnswerSelect({
  name,
  label,
  value,
}: {
  name: string;
  label: string;
  value: string;
}) {
  return (
    <p>
      <label>
        {label}
        <select name={name} defaultValue={value}>
          {GROWTH_ANSWERS.map((a) => (
            <option key={a} value={a}>
              {GROWTH_ANSWER_LABELS[a]}
            </option>
          ))}
        </select>
      </label>
    </p>
  );
}

export function GrowthForm({ id, check }: { id: string; check: GrowthCheck }) {
  const [state, action, pending] = useActionState(saveGrowthCheckAction, initial);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <AnswerSelect name="graduates" label="高学歴の新卒社員がいる" value={check.graduates} />
      <AnswerSelect
        name="product"
        label="みんなが欲しいと思う商品を提供している"
        value={check.product}
      />
      <p>
        <label>
          メモ
          <textarea name="note" defaultValue={check.note} maxLength={GROWTH_NOTE_MAX_LENGTH} />
        </label>
      </p>
      <button type="submit" disabled={pending}>
        保存する
      </button>
      {state.error ? <p role="alert">{state.error}</p> : null}
      {isBothNo(check) ? <p>2 つとも「いいえ」です。見送りの目安です</p> : null}
    </form>
  );
}
