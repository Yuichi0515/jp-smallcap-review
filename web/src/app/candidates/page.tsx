import Link from "next/link";
import { formatReasons, formatScore, formatYen } from "@/lib/candidates/format";
import {
  loadCandidates,
  parseStrategy,
  STRATEGIES,
  STRATEGY_LABELS,
} from "@/lib/candidates/load";
import { createClient } from "@/lib/supabase/server";

/** 候補の画面。戦略ごとに最新の実行日の候補を順位順に出す。 */
export default async function CandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ strategy?: string | string[] }>;
}) {
  const strategy = parseStrategy((await searchParams).strategy);
  const supabase = await createClient();
  const { runDate, rows } = await loadCandidates(supabase, strategy);

  return (
    <main>
      <h1>候補</h1>
      <nav aria-label="戦略">
        {STRATEGIES.map((s) => (
          <Link
            key={s}
            href={`/candidates?strategy=${s}`}
            aria-current={s === strategy ? "page" : undefined}
            style={{ marginRight: "1rem", fontWeight: s === strategy ? "bold" : "normal" }}
          >
            {STRATEGY_LABELS[s]}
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
              <th>銘柄コード</th>
              <th>銘柄名</th>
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
                  <Link href={`/stocks/${encodeURIComponent(r.code)}`}>{r.code}</Link>
                </td>
                <td>{r.name ?? "-"}</td>
                <td>{formatScore(r.score)}</td>
                <td>{formatYen(r.marketCap)}</td>
                <td>{formatYen(r.avgTurnover20d)}</td>
                <td>{r.kiyoharaLevel ?? "-"}</td>
                <td>{r.temperature ?? "-"}</td>
                <td>{formatReasons(r.reasons)}</td>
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
