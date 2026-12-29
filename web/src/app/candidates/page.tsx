import Link from "next/link";
import { formatMergedReasons, formatReasons, formatScore, formatYen } from "@/lib/candidates/format";
import {
  CANDIDATE_STRATEGIES,
  CANDIDATE_STRATEGY_LABELS,
  loadCandidates,
  parseCandidateStrategy,
} from "@/lib/candidates/load";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";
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
      <nav aria-label="戦略">
        {CANDIDATE_STRATEGIES.map((s) => (
          <Link
            key={s}
            href={`/candidates?strategy=${s}`}
            aria-current={s === strategy ? "page" : undefined}
            style={{ marginRight: "1rem", fontWeight: s === strategy ? "bold" : "normal" }}
          >
            {CANDIDATE_STRATEGY_LABELS[s]}
          </Link>
        ))}
      </nav>
      <p>最新の実行日: {runDate ?? "未実行"}</p>
      {rows.length === 0 ? (
        <p>まだ候補がありません</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>順位</th>
              <th>銘柄</th>
              <th>スコア</th>
              <th>時価総額</th>
              <th>20日平均売買代金</th>
              <th>清原流の判定</th>
              <th>市場の体温</th>
              <th>選定理由</th>
              <th>仮説</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code}>
                <td>{r.rank ?? "-"}</td>
                <td>
                  <Link href={`/stocks/${encodeURIComponent(r.code)}`}>{stockLabel(r.name, r.code)}</Link>
                </td>
                <td>{formatScore(r.score)}</td>
                <td>{formatYen(r.marketCap)}</td>
                <td>{formatYen(r.avgTurnover20d)}</td>
                <td>{r.kiyoharaLevel ?? "-"}</td>
                <td>{r.temperature ?? "-"}</td>
                <td>{strategy === "merged" ? formatMergedReasons(r.reasons) : formatReasons(r.reasons)}</td>
                <td>
                  <Link href={`/hypotheses/new?code=${encodeURIComponent(r.code)}`}>
                    仮説を立てる
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
