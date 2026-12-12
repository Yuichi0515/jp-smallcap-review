"use client";

import { useActionState, useState } from "react";
import { createReview, saveAiResultAction, type ReviewFormState } from "./actions";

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

/** まとめ文をクリップボードにコピーする。 */
export function CopyButton({ text }: { text: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMsg("コピーしました。claude.ai に貼って分析してください");
    } catch {
      setMsg("コピーできませんでした。下の文章を手で選んでコピーしてください");
    }
  }
  return (
    <>
      <button type="button" onClick={copy}>
        分析用の文章をコピー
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
