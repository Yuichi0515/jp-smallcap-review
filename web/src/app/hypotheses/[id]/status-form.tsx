"use client";

import { useActionState } from "react";
import type { HypothesisStatus } from "@/lib/hypotheses/load";
import { type HypothesisFormState, updateStatus } from "../actions";
import styles from "./detail.module.css";

const initial: HypothesisFormState = { error: null };

const ACTIONS: { status: HypothesisStatus; label: string }[] = [
  { status: "open", label: "検証中に戻す" },
  { status: "confirmed", label: "当たり" },
  { status: "rejected", label: "外れ" },
  { status: "closed", label: "判定せずに終える" },
];

/** 仮説の結果をつける。今の状態のボタンは出さない。 */
export function StatusForm({ id, status }: { id: string; status: HypothesisStatus }) {
  const [state, action, pending] = useActionState(updateStatus, initial);
  return (
    <form action={action} className={styles.result}>
      <input type="hidden" name="id" value={id} />
      <div>
        <h2>{status === "open" ? "この仮説の結果をつける" : "結果を変える"}</h2>
        <small>あとから変えられます。</small>
      </div>
      <div className={styles.buttons}>
        {ACTIONS.filter((a) => a.status !== status).map((a) => (
          <button key={a.status} type="submit" name="status" value={a.status} disabled={pending}>
            {a.label}
          </button>
        ))}
      </div>
      {state.error ? <p role="alert">{state.error}</p> : null}
    </form>
  );
}
