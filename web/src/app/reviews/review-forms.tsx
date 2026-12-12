"use client";

import { useActionState } from "react";
import { createReview, type ReviewFormState } from "./actions";

const initial: ReviewFormState = { error: null };

export function ReviewForm({ start, end }: { start: string; end: string }) {
  const [state, action, pending] = useActionState(createReview, initial);
  return (
    <form action={action}>
      <p>
        <label>
          開始日 <input type="date" name="periodStart" defaultValue={start} required />
        </label>{" "}
        <label>
          終了日 <input type="date" name="periodEnd" defaultValue={end} required />
        </label>
      </p>
      <p>
        <label>
          振り返り
          <br />
          <textarea name="body" rows={6} cols={60} required maxLength={5000} />
        </label>
      </p>
      {state.error ? <p role="alert">{state.error}</p> : null}
      <button type="submit" disabled={pending}>
        保存する
      </button>
    </form>
  );
}
