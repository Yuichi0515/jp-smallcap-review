"use client";

import { useActionState, useState } from "react";
import { AI_RESULT_MAX_LENGTH } from "@/lib/reviews/validate";
import {
  type AiReviewState,
  createReview,
  type ReviewFormState,
  saveAiResultAction,
  saveAiReviewAction,
} from "./actions";

const initial: ReviewFormState = { error: null };

const aiInitial: AiReviewState = { seq: 0, error: null, message: null, answer: "" };

/** 振り返り用の文章への Claude の答えを、そのまま貼って保存する。 */
export function AiReviewForm() {
  const [state, action, pending] = useActionState(saveAiReviewAction, aiInitial);
  return (
    <form action={action}>
      <p>
        <label>
          Claude の答え（最後まで全部貼り付け）
          {/* 送信のたびに作り直す。保存できたら空に、失敗したら入力を戻す */}
          <textarea
            key={state.seq}
            name="answer"
            rows={4}
            required
            maxLength={AI_RESULT_MAX_LENGTH}
            defaultValue={state.answer}
          />
        </label>
      </p>
      {state.error ? <p role="alert">{state.error}</p> : null}
      {state.message ? <p role="status">{state.message}</p> : null}
      <button type="submit" disabled={pending}>
        保存する
      </button>
    </form>
  );
}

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

/** まとめ文をクリップボードにコピーする。 */
export function CopyButton({ text, label = "分析用の文章をコピー" }: { text: string; label?: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMsg("コピーしました。Claude に貼ってください");
    } catch {
      setMsg("コピーできませんでした。下の文章を手で選んでコピーしてください");
    }
  }
  return (
    <>
      <button type="button" onClick={copy}>
        {label}
      </button>
      {msg ? <span role="status"> {msg}</span> : null}
    </>
  );
}

export function AiResultForm({ id, current }: { id: string; current: string | null }) {
  const [state, action, pending] = useActionState(saveAiResultAction, initial);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <p>
        <label>
          AI の分析結果を貼り戻す
          <br />
          <textarea name="aiResult" rows={6} cols={60} required maxLength={20000} defaultValue={current ?? ""} />
        </label>
      </p>
      {state.error ? <p role="alert">{state.error}</p> : null}
      <button type="submit" disabled={pending}>
        分析結果を保存
      </button>
    </form>
  );
}
