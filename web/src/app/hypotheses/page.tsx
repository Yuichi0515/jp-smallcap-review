import Link from "next/link";
import {
  groupByStatus,
  HYPOTHESIS_STATUSES,
  loadHypotheses,
  STATUS_LABELS,
} from "@/lib/hypotheses/load";
import { createClient } from "@/lib/supabase/server";

/** 仮説の一覧。状態別に、新しい順に出す。 */
export default async function HypothesesPage() {
  const supabase = await createClient();
  const groups = groupByStatus(await loadHypotheses(supabase));

  return (
    <main>
      <h1>仮説</h1>
      {HYPOTHESIS_STATUSES.map((s) => (
        <section key={s}>
          <h2>
            {STATUS_LABELS[s]}（{groups[s].length}）
          </h2>
          {groups[s].length === 0 ? (
            <p>ありません</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>銘柄コード</th>
                  <th>銘柄名</th>
                  <th>本文</th>
                  <th>作成日</th>
                </tr>
              </thead>
              <tbody>
                {groups[s].map((h) => (
                  <tr key={h.id}>
                    <td>
                      <Link href={`/stocks/${encodeURIComponent(h.code)}`}>{h.code}</Link>
                    </td>
                    <td>{h.name ?? "-"}</td>
                    <td>
                      <Link href={`/hypotheses/${h.id}`}>{h.excerpt}</Link>
                    </td>
                    <td>{h.createdDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ))}
    </main>
  );
}
