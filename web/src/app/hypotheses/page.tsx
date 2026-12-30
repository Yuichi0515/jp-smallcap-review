import Link from "next/link";
import { formatPercent, VERDICT_LABELS } from "@/lib/hypotheses/checks";
import { parseStatus } from "@/lib/hypotheses/detail";
import { groupByStatus, HYPOTHESIS_STATUSES, loadHypotheses, STATUS_LABELS } from "@/lib/hypotheses/load";
import { loadPriceChange } from "@/lib/hypotheses/price";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";
import styles from "./hypotheses.module.css";

/** 仮説の一覧。状態をタブで切り替え、新しい順に出す。 */
export default async function HypothesesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>;
}) {
  const status = parseStatus((await searchParams).status) ?? "open";
  const supabase = await createClient();
  const groups = groupByStatus(await loadHypotheses(supabase));
  const rows = await Promise.all(
    groups[status].map(async (h) => ({
      ...h,
      // 株価が読めなくても、一覧は出す。
      price: await loadPriceChange(supabase, h.code, h.createdDate).catch(() => null),
    })),
  );

  return (
    <main>
      <div className={styles.title}>
        <h1>仮説</h1>
        {/* 仮説は会社を決めてから立てるので、候補の画面へ進む */}
        <Link className={styles.primary} href="/candidates">
          候補から仮説を立てる
        </Link>
      </div>
      <nav aria-label="状態" className={styles.tabs}>
        {HYPOTHESIS_STATUSES.map((s) => (
          <Link key={s} href={`/hypotheses?status=${s}`} aria-current={s === status ? "page" : undefined}>
            {STATUS_LABELS[s]} {groups[s].length}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p>「{STATUS_LABELS[status]}」の仮説はありません</p>
      ) : (
        <ul className={styles.list}>
          {rows.map((h) => (
            <li key={h.id}>
              <div>
                <Link className={styles.name} href={`/hypotheses/${h.id}`}>
                  {stockLabel(h.name, h.code)}
                </Link>
                <small>{h.createdDate} に作成</small>
              </div>
              <p>{h.excerpt}</p>
              <div>
                {h.check ? (
                  <span className={h.check.verdict === "warning" ? styles.warning : styles.onTrack}>
                    {VERDICT_LABELS[h.check.verdict]}
                  </span>
                ) : (
                  "決算はまだ"
                )}
                <small>{h.check?.reasons.join("、")}</small>
              </div>
              <div>
                <strong className={(h.price?.rate ?? 0) < 0 ? styles.loss : styles.gain}>
                  {formatPercent(h.price?.rate ?? null)}
                </strong>
                <small>作成からの株価</small>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
