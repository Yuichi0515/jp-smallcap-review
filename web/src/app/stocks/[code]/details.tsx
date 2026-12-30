import type { ReactNode } from "react";
import styles from "./stock.module.css";

/** 要約の 1 行。中身があれば、押すと開く。無ければ要約だけを出す。 */
export function Fold({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  const line = (
    <>
      <strong>{title}</strong>
      <span>{note}</span>
    </>
  );
  const empty = Array.isArray(children) ? children.every((c) => !c) : !children;
  if (empty) return <div className={styles.fold}>{line}</div>;
  return (
    <details className={styles.fold}>
      <summary>{line}</summary>
      {children}
    </details>
  );
}

/** 見出しと値の組。 */
export function Facts({ items }: { items: [string, string][] }) {
  return (
    <dl className={styles.facts}>
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 見出しと行だけの表。 */
export function DataTable({ heads, rows }: { heads: string[]; rows: ReactNode[][] }) {
  return (
    <table>
      <thead>
        <tr>
          {heads.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, i) => (
          <tr key={i}>
            {cells.map((c, k) => (
              <td key={heads[k]}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
