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
import styles from "./detail.module.css";

const initial: HypothesisFormState = { error: null };

function AnswerChoice({
  name,
  label,
  value,
}: {
  name: string;
  label: string;
  value: string;
}) {
  return (
    <fieldset className={styles.answer}>
      <legend>{label}</legend>
      {GROWTH_ANSWERS.map((a) => (
        <label key={a}>
          <input type="radio" name={name} value={a} defaultChecked={a === value} />
          {GROWTH_ANSWER_LABELS[a]}
        </label>
      ))}
    </fieldset>
  );
}

export function GrowthForm({ id, check }: { id: string; check: GrowthCheck }) {
  const [state, action, pending] = useActionState(saveGrowthCheckAction, initial);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <AnswerChoice name="graduates" label="高学歴の新卒社員がいる" value={check.graduates} />
      <AnswerChoice
        name="product"
        label="みんなが欲しいと思う商品を提供している"
        value={check.product}
      />
      <p>
        <label>
          メモ
          <textarea className={styles.note} name="note" rows={2} defaultValue={check.note} maxLength={GROWTH_NOTE_MAX_LENGTH} />
        </label>
      </p>
      <button type="submit" disabled={pending}>
        確認を保存する
      </button>
      {state.error ? <p role="alert">{state.error}</p> : null}
      {isBothNo(check) ? <p>2 つとも「いいえ」です。見送りの目安です</p> : null}
    </form>
  );
}
