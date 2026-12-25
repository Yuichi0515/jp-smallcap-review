import type { BacktestRow } from "@/lib/backtest/load";
import { buildResultRows, hasPending, PENDING_MESSAGE, statusLabel } from "@/lib/backtest/view";
import { formatDateTime } from "@/lib/tuning/format";

/** 過去検証の一覧と結果の表。清原流・遠藤流・合流の画面で使い回す。 */
export function BacktestList({
  backtests,
  versionOf,
}: {
  backtests: BacktestRow[];
  versionOf: Map<string, number>;
}) {
  return (
    <section>
      <h2>過去検証の一覧</h2>
      {hasPending(backtests) && <p>{PENDING_MESSAGE}</p>}
      {backtests.length === 0 && <p>まだ過去検証はありません</p>}
      {backtests.map((b) => (
        <article key={b.id}>
          <h3>
            {b.conditionId && versionOf.has(b.conditionId) ? `v${versionOf.get(b.conditionId)}` : "-"} /{" "}
            {statusLabel(b.status)} / 依頼 {formatDateTime(b.requestedAt)}
          </h3>
          <p>
            調整用 {b.trainFrom} 〜 {b.trainTo} / 確認用 {b.testFrom} 〜 {b.testTo}
          </p>
          {b.status === "failed" && b.error && <p role="alert">{b.error}</p>}
          {b.status === "done" && b.results && (
            <table>
              <thead>
                <tr>
                  <th>期間</th>
                  <th>日数</th>
                  <th>件数</th>
                  <th>平均リターン</th>
                  <th>勝率</th>
                  <th>TOPIX との差</th>
                  <th>小型株平均との差</th>
                  <th>最大下落（平均）</th>
                  <th>最大下落（最悪）</th>
                </tr>
              </thead>
              <tbody>
                {buildResultRows(b.results).map((r) => (
                  <tr key={`${r.period}-${r.horizon}`}>
                    <td>{r.period}</td>
                    <td>{r.horizon}</td>
                    <td>{r.count}</td>
                    <td>{r.avgReturn}</td>
                    <td>{r.winRate}</td>
                    <td>{r.avgExcess}</td>
                    <td>{r.avgExcessUniverse}</td>
                    <td>{r.avgMaxDrawdown}</td>
                    <td>{r.worstMaxDrawdown}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </article>
      ))}
    </section>
  );
}
