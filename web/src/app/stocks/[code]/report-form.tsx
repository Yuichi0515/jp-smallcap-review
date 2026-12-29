"use client";

import { useActionState, useState } from "react";
import {
  FRAMEWORK_LABELS,
  FRAMEWORKS,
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
  onFrameworkChange,
}: {
  code: string;
  hypotheses: HypothesisOption[];
  framework: Framework;
  onFrameworkChange: (f: Framework) => void;
}) {
  const [state, action, pending] = useActionState(saveReportAction, initial);
  return (
    <form action={action}>
      <input type="hidden" name="code" value={code} />
      {/* 送信のたびに入力欄を作り直す。保存できたら空に、失敗したら入力を戻す */}
      <ReportFields
        key={state.seq}
        values={state.values}
        hypotheses={hypotheses}
        framework={framework}
        onFrameworkChange={onFrameworkChange}
      />
      {state.error ? <p role="alert">{state.error}</p> : null}
      {state.saved ? <p role="status">保存しました</p> : null}
      <button type="submit" disabled={pending}>
        レポートを保存
      </button>
    </form>
  );
}

function ReportFields({
  values,
  hypotheses,
  framework,
  onFrameworkChange,
}: {
  values: ReportValues | null;
  hypotheses: HypothesisOption[];
  framework: Framework;
  onFrameworkChange: (f: Framework) => void;
}) {
  const [verdict, setVerdict] = useState(values?.verdict ?? "");
  const [touched, setTouched] = useState(Boolean(values?.verdict));
  return (
    <>
      <p>
        視点:{" "}
        {FRAMEWORKS.map((f) => (
          <label key={f}>
            <input
              type="radio"
              name="framework"
              value={f}
              checked={f === framework}
              onChange={() => onFrameworkChange(f)}
              required
            />
            {FRAMEWORK_LABELS[f]}{" "}
          </label>
        ))}
      </p>
      <p>
        <label>
          レポート（claude.ai の回答をそのまま貼り付け）
          <br />
          <textarea
            name="body"
            rows={12}
            cols={80}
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
