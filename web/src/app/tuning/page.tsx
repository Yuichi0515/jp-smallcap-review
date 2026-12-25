import Link from "next/link";
import { Suspense } from "react";
import { loadBacktests, loadMetricRange } from "@/lib/backtest/load";
import { defaultPeriods } from "@/lib/backtest/request";
import { buildResultRows, hasPending, PENDING_MESSAGE, statusLabel } from "@/lib/backtest/view";
import { parseStrategy, STRATEGIES, STRATEGY_LABELS } from "@/lib/candidates/load";
import { createClient } from "@/lib/supabase/server";
import { loadConditionVersions } from "@/lib/tuning/data";
import { formatDateTime, parseVersion, pickVersion } from "@/lib/tuning/format";
import { PreviewSection } from "./preview-section";
import { ActivateButton, BacktestForm, TuningForm } from "./tuning-form";

/** チューニング画面。戦略ごとの版の一覧と、選んだ版の条件のプレビュー。 */
export default async function TuningPage({
  searchParams,
}: {
  searchParams: Promise<{ strategy?: string | string[]; version?: string | string[]; edit?: string | string[] }>;
}) {
  const sp = await searchParams;
  const strategy = parseStrategy(sp.strategy);
  const supabase = await createClient();
  const [versions, backtests] = await Promise.all([
    loadConditionVersions(supabase, strategy),
    loadBacktests(supabase, strategy),
  ]);
  const selected = pickVersion(versions, parseVersion(sp.version));
  const active = versions.find((v) => v.isActive) ?? null;

  const range = selected ? await loadMetricRange(supabase) : null;
  const periods = range ? defaultPeriods(range.first, range.last) : null;
  const versionOf = new Map(versions.map((v) => [v.id, v.version]));

  return (
    <main>
      <h1>チューニング（{STRATEGY_LABELS[strategy]}）</h1>
      <nav aria-label="戦略">
        {STRATEGIES.map((s) => (
          <Link
            key={s}
            href={`/tuning?strategy=${s}`}
            aria-current={s === strategy ? "page" : undefined}
            style={{
              marginRight: "1rem",
              fontWeight: s === strategy ? "bold" : "normal",
              textDecoration: s === strategy ? "none" : "underline",
            }}
          >
            {s === strategy ? `▶ ${STRATEGY_LABELS[s]}` : STRATEGY_LABELS[s]}
          </Link>
        ))}
        <Link href="/tuning/merged" style={{ textDecoration: "underline" }}>
          合流
        </Link>
      </nav>
      {versions.length === 0 ? (
        <p>まだ条件の版がありません</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>版</th>
              <th>有効</th>
              <th>表示</th>
              <th>メモ</th>
              <th>作成日時</th>
              <th>プレビュー</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id}>
                <td>v{v.version}</td>
                <td>{v.isActive ? "有効" : "-"}</td>
                <td>{selected?.version === v.version ? "表示中" : "-"}</td>
                <td>{v.note ?? "-"}</td>
                <td>{formatDateTime(v.createdAt)}</td>
                <td>
                  <Link
                    href={`/tuning?strategy=${strategy}&version=${v.version}`}
                    aria-current={selected?.version === v.version ? "page" : undefined}
                  >
                    見る
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {selected && (
        <>
          {!selected.isActive && <ActivateButton strategy={strategy} id={selected.id} />}
          {sp.edit === "1" ? (
            <TuningForm
              key={selected.id}
              strategy={strategy}
              baseId={selected.id}
              baseVersion={selected.version}
              params={selected.params}
            />
          ) : (
            <p>
              <Link href={`/tuning?strategy=${strategy}&version=${selected.version}&edit=1`}>
                複製して編集
              </Link>
            </p>
          )}
        </>
      )}
      {selected && (
        <section>
          <h2>過去検証（v{selected.version}）</h2>
          <BacktestForm key={selected.id} conditionId={selected.id} periods={periods} />
        </section>
      )}
      <section>
        <h2>過去検証の一覧</h2>
        {hasPending(backtests) && <p>{PENDING_MESSAGE}</p>}
        {backtests.length === 0 && <p>まだ過去検証はありません</p>}
        {backtests.map((b) => (
          <article key={b.id}>
            <h3>
              {b.conditionId && versionOf.has(b.conditionId) ? `v${versionOf.get(b.conditionId)}` : "-"}{" "}
              / {statusLabel(b.status)} / 依頼 {formatDateTime(b.requestedAt)}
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
      {sp.version !== undefined && !selected && <p>指定された版が見つかりません</p>}
      {selected && !active && <p>有効な版がないため、プレビューを出せません</p>}
      {selected && active && (
        <Suspense
          key={`${strategy}-${selected.version}`}
          fallback={<p role="status">プレビューを計算中…</p>}
        >
          <PreviewSection strategy={strategy} selected={selected} active={active} />
        </Suspense>
      )}
    </main>
  );
}
