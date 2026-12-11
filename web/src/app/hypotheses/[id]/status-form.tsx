"use client";

import { useActionState } from "react";
import type { HypothesisStatus } from "@/lib/hypotheses/load";
import { type HypothesisFormState, updateStatus } from "../actions";

const initial: HypothesisFormState = { error: null };

export function StatusForm({
  id,
  status,
  options,
}: {
  id: string;
  status: HypothesisStatus;
  options: { value: HypothesisStatus; label: string }[];
}) {
  const [state, action, pending] = useActionState(updateStatus, initial);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <label>
        状態
        <select name="status" defaultValue={status}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>{" "}
      <button type="submit" disabled={pending}>
        更新する
      </button>
      {state.error ? <p role="alert">{state.error}</p> : null}
    </form>
  );
}
