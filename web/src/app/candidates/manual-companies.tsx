import Link from "next/link";
import { analysisHref } from "@/lib/analysis/targets-format";
import { formatYen } from "@/lib/candidates/format";
import { loadManualCompanies, type ManualCompany } from "@/lib/candidates/manual";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";
import { removeCompanyAction } from "./actions";
import { AddCompany } from "./add-company";
import styles from "./candidates.module.css";

/** 「自分で追加した会社」の節。読み込みに失敗してもこの節だけに文を出す。 */
export async function ManualCompanies() {
  let rows: ManualCompany[] | null;
  try {
    rows = await loadManualCompanies(await createClient());
  } catch {
    rows = null;
  }
  return (
    <section className={styles.manual}>
      <h2>自分で追加した会社{rows?.length ? ` ${rows.length} 社` : ""}</h2>
      <AddCompany />
      {rows === null ? <p>追加した会社を読み込めませんでした</p> : null}
      {rows?.length ? (
        <ul>
          {rows.map((c) => {
            const label = stockLabel(c.name, c.code);
            return (
              <li key={c.code}>
                <div>
                  <Link className={styles.name} href={`/stocks/${encodeURIComponent(c.code)}`}>
                    {label}
                  </Link>
                  <small>
                    {c.code}、時価総額 {formatYen(c.marketCap)}、体温 {c.temperature ?? "-"}
                  </small>
                  <small>
                    {c.lastReport ? `${c.lastReport.date} に分析（${c.lastReport.verdict}）` : "まだ分析していません"}
                  </small>
                </div>
                <Link className={styles.next} href={analysisHref(c.code)}>
                  {c.lastReport ? "もう一度分析する" : "分析する"}
                </Link>
                <form action={removeCompanyAction}>
                  <input type="hidden" name="code" value={c.code} />
                  <button type="submit" aria-label={`${label}を一覧から外す`}>
                    外す
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
