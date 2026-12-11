"use client";

import { useActionState } from "react";
import { createHypothesis, type HypothesisFormState } from "../actions";

const initial: HypothesisFormState = { error: null };

export function HypothesisForm({ code }: { code: string }) {
  const [state, action, pending] = useActionState(createHypothesis, initial);
  return (
    <form action={action}>
      <input type="hidden" name="code" value={code} />
      <p>
        <label>
          仮説の本文
          <br />
          <textarea name="body" rows={6} cols={60} required maxLength={2000} />
        </label>
      </p>
      {state.error ? <p role="alert">{state.error}</p> : null}
      <button type="submit" disabled={pending}>
        保存する
      </button>
    </form>
  );
}
