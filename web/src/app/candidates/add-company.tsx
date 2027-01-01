"use client";

import Link from "next/link";
import { useActionState } from "react";
import { analysisHref } from "@/lib/analysis/targets-format";
import { stockLabel } from "@/lib/stocks/label";
import { type AddState, addCompanyAction } from "./actions";
import styles from "./candidates.module.css";

const INITIAL: AddState = { query: "", error: null, added: null, found: [] };

/** 証券コードか会社名で会社を足す入力欄。当てはまる会社が複数あれば、下に並べて選んでもらう。 */
export function AddCompany() {
  const [state, action, pending] = useActionState(addCompanyAction, INITIAL);
  return (
    <>
      <form action={action} className={styles.add}>
        <label htmlFor="add-company">証券コードか会社名</label>
        <input
          id="add-company"
          name="query"
          defaultValue={state.query}
          placeholder="例: 7371、Zenken"
          maxLength={50}
          autoComplete="off"
          required
        />
        <button type="submit" disabled={pending}>
          追加する
        </button>
      </form>
      {state.error ? (
        <p role="alert" className="error">
          {state.error}
        </p>
      ) : null}
      {state.added ? (
        <p role="status">
          {stockLabel(state.added.name, state.added.code)}を追加しました。
          <Link href={analysisHref(state.added.code)}>分析する</Link>
        </p>
      ) : null}
      {state.found.length > 0 ? (
        <form action={action} className={styles.found}>
          <p role="status">追加する会社を選んでください。{state.found.length >= 10 ? "先頭の 10 社を出しています。" : ""}</p>
          <ul>
            {state.found.map((c) => (
              <li key={c.code}>
                <button type="submit" name="code" value={c.code} disabled={pending}>
                  {stockLabel(c.name, c.code)}
                </button>
                <small>
                  {c.code}、{c.market ?? "市場は不明"}
                </small>
              </li>
            ))}
          </ul>
        </form>
      ) : null}
    </>
  );
}
