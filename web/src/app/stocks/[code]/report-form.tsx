"use client";

import { useActionState, useState } from "react";
import {
  type Framework,
  guessVerdict,
  REPORT_MAX_LENGTH,
  VERDICT_LABELS,
  VERDICTS,
} from "@/lib/analysis/validate";
import type { HypothesisOption } from "@/lib/analysis/store";
import { type ReportFormState, type ReportValues, saveReportAction } from "./actions";

const initial: ReportFormState = { seq: 0, error: null, saved: false, values: null };

/** claude.ai で分析したレポートを貼り戻して保存するフォーム。 */
export function ReportForm({
  code,
  hypotheses,
  framework,
}: {
  code: string;
  hypotheses: HypothesisOption[];
  framework: Framework;
}) {
  const [state, action, pending] = useActionState(saveReportAction, initial);
  return (
    <form action={action}>
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="framework" value={framework} />
      {/* 送信のたびに入力欄を作り直す。保存できたら空に、失敗したら入力を戻す */}
      <ReportFields
        key={state.seq}
        values={state.values}
        hypotheses={hypotheses}
      />
      {state.error ? <p role="alert">{state.error}</p> : null}
      {state.saved ? <p role="status">保存しました</p> : null}
      <button type="submit" disabled={pending}>
        保存する
      </button>
    </form>
  );
}

function ReportFields({
  values,
  hypotheses,
}: {
  values: ReportValues | null;
  hypotheses: HypothesisOption[];
}) {
  const [verdict, setVerdict] = useState(values?.verdict ?? "");
  const [touched, setTouched] = useState(Boolean(values?.verdict));
  return (
    <>
      <p>
        <label>
          Claude の答え（そのまま貼り付け）
          <textarea
            name="body"
            rows={4}
            required
            maxLength={REPORT_MAX_LENGTH}
            defaultValue={values?.body ?? ""}
            onChange={(e) => {
              if (!touched) setVerdict(guessVerdict(e.target.value) ?? "");
            }}
          />
        </label>
      </p>
      <p>
        <label>
          結論{" "}
          <select
            name="verdict"
            required
            value={verdict}
            onChange={(e) => {
              setVerdict(e.target.value);
              setTouched(true);
            }}
          >
            <option value="">選んでください</option>
            {VERDICTS.map((v) => (
              <option key={v} value={v}>
                {VERDICT_LABELS[v]}
              </option>
            ))}
          </select>
        </label>
      </p>
      {hypotheses.length > 0 ? (
        <p>
          <label>
            ひも付ける仮説{" "}
            <select name="hypothesisId" defaultValue={values?.hypothesisId ?? ""}>
              <option value="">なし</option>
              {hypotheses.map((h) => (
                <option key={h.id} value={h.id}>
                  [{h.status}] {h.body.length > 40 ? `${h.body.slice(0, 40)}…` : h.body}
                </option>
              ))}
            </select>
          </label>
        </p>
      ) : null}
    </>
  );
}
