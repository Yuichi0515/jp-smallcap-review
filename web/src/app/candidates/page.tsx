import Link from "next/link";
import { formatScore, formatYen, splitReasons } from "@/lib/candidates/format";
import {
  CANDIDATE_STRATEGIES,
  CANDIDATE_STRATEGY_LABELS,
  loadCandidates,
  parseCandidateStrategy,
} from "@/lib/candidates/load";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";
import styles from "./candidates.module.css";
import { ManualCompanies } from "./manual-companies";
import { TodayTargets } from "./today-targets";

/** 候補の画面。戦略ごとに最新の実行日の候補を順位順に出す。 */
export default async function CandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ strategy?: string | string[] }>;
}) {
  const strategy = parseCandidateStrategy((await searchParams).strategy);
  const supabase = await createClient();
  const { runDate, rows } = await loadCandidates(supabase, strategy);

  return (
    <main>
      <h1>候補</h1>
      <TodayTargets />
      <ManualCompanies />
      <div className={styles.heading}>
        <h2>候補 {rows.length} 件</h2>
        <nav aria-label="戦略" className={styles.tabs}>
          {CANDIDATE_STRATEGIES.map((s) => (
            <Link key={s} href={`/candidates?strategy=${s}`} aria-current={s === strategy ? "page" : undefined}>
              {CANDIDATE_STRATEGY_LABELS[s]}
            </Link>
          ))}
        </nav>
        <span>{runDate ? `${runDate} の選定` : "まだ選定していません"}</span>
      </div>
      {rows.length === 0 ? (
        <p>まだ候補がありません</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>順位</th>
              <th>銘柄</th>
              <th>スコア</th>
              <th>選んだ理由</th>
              <th>時価総額</th>
              <th>売買代金（20日平均）</th>
              <th>体温</th>
              <th>次の作業</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const { plus, minus } = splitReasons(r.reasons);
              return (
                <tr key={r.code}>
                  <td className={styles.rank}>{r.rank ?? "-"}</td>
                  <td>
                    <Link className={styles.name} href={`/stocks/${encodeURIComponent(r.code)}`}>
                      {stockLabel(r.name, r.code)}
                    </Link>
                    <small>{r.code}</small>
                  </td>
                  <td>
                    <strong>{formatScore(r.score)}</strong>
                    <div className={styles.bar} aria-hidden="true">
                      <i style={{ width: `${Math.min(100, Math.max(0, r.score ?? 0))}%` }} />
                    </div>
                  </td>
                  <td className={styles.reasons}>
                    {plus}
                    {minus ? <div className={styles.minus}>{minus}</div> : null}
                  </td>
                  <td data-label="時価総額">{formatYen(r.marketCap)}</td>
                  <td data-label="売買代金">{formatYen(r.avgTurnover20d)}</td>
                  <td data-label="体温">
                    <span className={r.temperature === "過熱" ? styles.hot : undefined}>{r.temperature ?? "-"}</span>
                  </td>
                  <td>
                    <Link className={styles.next} href={`/hypotheses/new?code=${encodeURIComponent(r.code)}`}>
                      仮説を立てる
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </main>
  );
}
