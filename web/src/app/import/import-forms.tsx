"use client";

import { useActionState } from "react";
import { stockLabel } from "@/lib/candidates/format";
import { OVER_LIMIT_MESSAGE } from "@/lib/portfolio/import";
import { previewCsv, previewManual, saveHoldings, type ImportFormState } from "./actions";

const initial: ImportFormState = { error: null, rows: null, overLimit: false, done: null };

const LABEL = { new: "取り込む", holding: "保有中", unknown: "銘柄一覧に無い" } as const;

export function ImportForms() {
  const [csv, csvAction, csvPending] = useActionState(previewCsv, initial);
  const [manual, manualAction, manualPending] = useActionState(previewManual, initial);
  const [save, saveAction, savePending] = useActionState(saveHoldings, initial);

  // 確認の表は、CSV があれば CSV、なければ手入力のものを出す
  const preview = csv.rows ? csv : manual.rows ? manual : null;
  const rows = preview?.rows ?? null;
  const error = save.error ?? csv.error ?? manual.error;

  return (
    <>
      <h2>CSV から</h2>
      <form action={csvAction}>
        <input type="file" name="file" accept=".csv,text/csv" required />{" "}
        <button type="submit" disabled={csvPending}>
          内容を確認する
        </button>
      </form>

      <h2>手入力</h2>
      <form action={manualAction}>
        <label>
          銘柄コード <input name="code" required maxLength={5} size={6} />
        </label>{" "}
        <label>
          株数 <input name="shares" type="number" min={1} step="any" required />
        </label>{" "}
        <label>
          取得単価 <input name="price" type="number" min={0} step="any" required />
        </label>{" "}
        <button type="submit" disabled={manualPending}>
          内容を確認する
        </button>
      </form>

      {error ? <p role="alert">{error}</p> : null}

      {save.done ? (
        <section>
          <h2>保存しました</h2>
          <p>{save.done.saved} 銘柄を保有として保存しました。</p>
          {save.done.skipped.length > 0 ? (
            <p>
              飛ばした銘柄:{" "}
              {save.done.skipped.map((r) => `${stockLabel(r.code, r.name)}（${LABEL[r.state]}）`).join("、")}
            </p>
          ) : null}
        </section>
      ) : rows ? (
        <section>
          <h2>確認</h2>
          <table>
            <thead>
              <tr>
                <th>銘柄コード</th>
                <th>銘柄名</th>
                <th>株数</th>
                <th>取得単価</th>
                <th>損切りライン（−20%）</th>
                <th>状態</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.code}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td>{r.shares}</td>
                  <td>{r.acquisitionPrice}円</td>
                  <td>{Math.round(r.stopLoss)}円</td>
                  <td>{LABEL[r.state]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {preview?.overLimit ? <p role="alert">{OVER_LIMIT_MESSAGE}</p> : null}
          <form action={saveAction}>
            <input type="hidden" name="rows" value={JSON.stringify(rows)} />
            <button
              type="submit"
              disabled={savePending || preview?.overLimit || !rows.some((r) => r.state === "new")}
            >
              保存する
            </button>
          </form>
        </section>
      ) : null}
    </>
  );
}
