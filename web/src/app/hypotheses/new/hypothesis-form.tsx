"use client";

import { startTransition, useActionState } from "react";
import {
  CHECK_METRIC_LABELS,
  CHECK_METRICS,
  CHECK_OP_LABELS,
  CHECK_OPS,
  CHECK_ROWS,
  CONDITION_MAX_LENGTH,
  CONDITION_TEXTS,
  displayValue,
  type HypothesisDraft,
  type NumberCheck,
} from "@/lib/hypotheses/conditions";
import { BODY_MAX_LENGTH } from "@/lib/hypotheses/validate";
import { createHypothesis, type HypothesisFormState } from "../actions";
import styles from "./new.module.css";

const initial: HypothesisFormState = { error: null };

/** 仮説の入力。分析の回答から作るときは、AI の案を入れておく。「なぜ有望か」だけが必須。 */
export function HypothesisForm({
  code,
  reportId,
  draft,
}: {
  code: string;
  reportId: string | null;
  draft: HypothesisDraft | null;
}) {
  const [state, action, pending] = useActionState(createHypothesis, initial);
  return (
    // onSubmit で送ると、エラーのときも React が入力を消さない
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
    >
      <input type="hidden" name="code" value={code} />
      {reportId ? <input type="hidden" name="report" value={reportId} /> : null}
      <p>
        <label>
          なぜ有望か
          <textarea name="body" rows={5} required maxLength={BODY_MAX_LENGTH} defaultValue={draft?.reason} />
        </label>
      </p>
      {CONDITION_TEXTS.map(([key, label]) => (
        <div key={key}>
          <p>
            <label>
              {label}
              <textarea name={key} rows={3} maxLength={CONDITION_MAX_LENGTH} defaultValue={draft?.[key] ?? ""} />
            </label>
          </p>
          {key === "win_condition" ? <CheckRows side="win" checks={draft?.win_checks ?? []} /> : null}
          {key === "lose_condition" ? <CheckRows side="lose" checks={draft?.lose_checks ?? []} /> : null}
        </div>
      ))}
      <p>
        <label>
          いつ結果を判断するか（購入から 8 週間以内）{" "}
          <input type="date" name="judge_on" defaultValue={draft?.judge_on ?? ""} />
        </label>
      </p>
      {state.error ? <p role="alert">{state.error}</p> : null}
      <button type="submit" disabled={pending}>
        この仮説を保存する
      </button>
    </form>
  );
}

/** 数字の条件の入力欄。値が空の行は保存しない。 */
function CheckRows({ side, checks }: { side: "win" | "lose"; checks: NumberCheck[] }) {
  return (
    <fieldset className={styles.checks}>
      <legend>数字の条件（使わない行は値を空にする）</legend>
      {Array.from({ length: CHECK_ROWS }, (_, i) => (
        <div key={i}>
          <select name={`${side}_metric_${i}`} aria-label="項目" defaultValue={checks[i]?.metric}>
            {CHECK_METRICS.map((m) => (
              <option key={m} value={m}>
                {CHECK_METRIC_LABELS[m]}
              </option>
            ))}
          </select>
          <input
            type="number"
            step="any"
            name={`${side}_value_${i}`}
            aria-label="値"
            defaultValue={checks[i] ? displayValue(checks[i]) : ""}
          />
          <select name={`${side}_op_${i}`} aria-label="以上か以下" defaultValue={checks[i]?.op}>
            {CHECK_OPS.map((o) => (
              <option key={o} value={o}>
                {CHECK_OP_LABELS[o]}
              </option>
            ))}
          </select>
        </div>
      ))}
    </fieldset>
  );
}
