"use client";

import { useActionState } from "react";
import { createProposal, decideProposalAction, type ProposalFormState } from "./actions";

const initial: ProposalFormState = { error: null };

export function ProposalForm({ month }: { month: string }) {
  const [state, action, pending] = useActionState(createProposal, initial);
  return (
    <form action={action}>
      <p>
        <label>
          月 <input type="month" name="periodMonth" defaultValue={month} required />
        </label>{" "}
        <label>
          対象{" "}
          <select name="target" defaultValue="screening">
            <option value="screening">条件</option>
            <option value="analysis">分析テンプレート</option>
          </select>
        </label>
      </p>
      <p>
        <label>
          改善案
          <br />
          <textarea name="body" rows={8} cols={60} required maxLength={20000} />
        </label>
      </p>
      {state.error ? <p role="alert">{state.error}</p> : null}
      <button type="submit" disabled={pending}>
        保存する
      </button>
    </form>
  );
}

export function DecisionForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(decideProposalAction, initial);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <p>
        <label>
          理由
          <br />
          <textarea name="note" rows={3} cols={60} required maxLength={2000} />
        </label>
      </p>
      {state.error ? <p role="alert">{state.error}</p> : null}
      <button type="submit" name="decision" value="adopted" disabled={pending}>
        採用
      </button>{" "}
      <button type="submit" name="decision" value="rejected" disabled={pending}>
        見送り
      </button>
    </form>
  );
}
