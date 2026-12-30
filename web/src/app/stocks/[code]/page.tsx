import Link from "next/link";
import { notFound } from "next/navigation";
import {
  buildPromptsByFramework,
  initialFramework,
  loadActiveTemplates,
  loadCompanyPicks,
  loadPromptHypotheses,
} from "@/lib/analysis/copy";
import { loadHypothesisOptions, loadReports } from "@/lib/analysis/store";
import { formatYen } from "@/lib/candidates/format";
import { formatPrice } from "@/lib/home/format";
import { loadHolding } from "@/lib/home/load";
import { loadHoldings } from "@/lib/plan/store";
import { loadEdinetMetrics } from "@/lib/stocks/edinet";
import { loadLargeHoldings, loadShareholders, toJstDate } from "@/lib/stocks/holders";
import { HORIZON_LABELS, loadStockDetail } from "@/lib/stocks/load";
import { stockLabel } from "@/lib/stocks/label";
import { loadTobDocs } from "@/lib/stocks/tob";
import { createClient } from "@/lib/supabase/server";
import { PriceChart } from "../../price-figure";
import { AnalysisInput } from "./analysis-input";
import { HoldingSummary } from "./holding-summary";
import { KeyNumbers } from "./key-numbers";
import { PastReports } from "./reports";
import styles from "./stock.module.css";

function fmt(v: number | null): string {
  return v === null ? "-" : v.toFixed(2);
}

/** 比率（0.05 → 5.00%）。 */
function pct(v: number | null): string {
  return v === null ? "-" : `${(v * 100).toFixed(2)}%`;
}

/** 銘柄詳細の画面。存在しないコードは 404。 */
export default async function StockPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const supabase = await createClient();
  const d = await loadStockDetail(supabase, decodeURIComponent(code));
  if (!d) notFound();
  // 分析用の文章の材料は、読めなくても銘柄ページの表示は止めない（null なら文章を出さない）
  const soft = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
  const [
    reports,
    hypotheses,
    edinet,
    holders,
    holdings,
    tobDocs,
    companyPicks,
    templates,
    ownHoldings,
    promptHypotheses,
    holding,
  ] = await Promise.all([
    loadReports(supabase, d.code),
    loadHypothesisOptions(supabase, d.code),
    loadEdinetMetrics(supabase, d.code),
    loadShareholders(supabase, d.code),
    loadLargeHoldings(supabase, d.code),
    loadTobDocs(supabase, d.code),
    soft(loadCompanyPicks(supabase, d.code)),
    loadActiveTemplates(supabase),
    soft(loadHoldings(supabase)),
    soft(loadPromptHypotheses(supabase, d.code)),
    soft(loadHolding(supabase, d.code)),
  ]);
  const prompts =
    companyPicks && ownHoldings && promptHypotheses
      ? buildPromptsByFramework({
          date: toJstDate(new Date().toISOString()),
          templates,
          holdings: ownHoldings,
          company: {
            code: d.code,
            name: d.name,
            picks: companyPicks.picks,
            metrics: d.metrics,
            edinet,
            mergedReasons: companyPicks.mergedReasons,
            shareholders: holders,
            largeHoldings: holdings,
            tobDocs,
            prices: d.prices,
            hypotheses: promptHypotheses,
          },
        })
      : null;
  const m = d.metrics;
  const last = d.prices.at(-1);
  const closes = d.prices.map((p) => p.close);
  const input = (
    <AnalysisInput
      code={d.code}
      hypotheses={hypotheses}
      prompts={prompts}
      initialFramework={initialFramework(companyPicks?.picks ?? [])}
    />
  );

  return (
    <main>
      <header className={styles.header}>
        <div>
          <span>
            {d.code}、{d.market ?? "市場は不明"}
          </span>
          <h1>{stockLabel(d.name, d.code)}</h1>
        </div>
        <div className={styles.price}>
          <strong>{formatPrice(last?.close ?? null)}</strong>
          <span>{last ? `${last.date} の終値` : "株価がありません"}</span>
        </div>
        <Link className={styles.button} href={`/hypotheses/new?code=${encodeURIComponent(d.code)}`}>
          仮説を立てる
        </Link>
      </header>

      {/* 持っていない会社は、次の作業（分析）を先に出す。持っている会社は、今の様子を先に出す */}
      {holding ? <HoldingSummary h={holding} /> : input}

      <section className={styles.chart}>
        <PriceChart closes={closes} entry={holding?.entry ?? null} height={200} />
        {closes.length > 1 ? (
          <p>
            <span>
              直近 {closes.length} 営業日の終値{holding?.entry ? "、点線は購入株価" : ""}
            </span>
            <span>
              最安 {formatPrice(Math.min(...closes))}、最高 {formatPrice(Math.max(...closes))}
            </span>
          </p>
        ) : null}
      </section>

      <KeyNumbers m={m} edinet={edinet} />
      <PastReports reports={reports} />
      {holding ? (
        <details>
          <summary className={styles.again}>もう一度分析する</summary>
          {input}
        </details>
      ) : null}

      <h2>指標{m ? `（${m.metricDate}）` : ""}</h2>
      {!m ? (
        <p>まだ指標がありません</p>
      ) : (
        <>
          <dl>
            <dt>時価総額</dt>
            <dd>{formatYen(m.marketCap)}</dd>
            <dt>PER</dt>
            <dd>{fmt(m.per)}</dd>
            <dt>PBR</dt>
            <dd>{fmt(m.pbr)}</dd>
            <dt>PSR</dt>
            <dd>{fmt(m.psr)}</dd>
            <dt>配当利回り</dt>
            <dd>{pct(m.dividendYield)}</dd>
            <dt>配当性向</dt>
            <dd>{pct(m.payoutRatio)}</dd>
            <dt>売上高成長率</dt>
            <dd>{pct(m.growthRate)}</dd>
            <dt>営業利益成長率</dt>
            <dd>{pct(m.opGrowth)}</dd>
            <dt>20日平均売買代金</dt>
            <dd>{formatYen(m.avgTurnover20d)}</dd>
            <dt>市場の体温</dt>
            <dd>{m.temperature ?? "-"}</dd>
            <dt>52週レンジ内の位置</dt>
            <dd>{pct(m.position52w)}</dd>
          </dl>

          <h2>清原流</h2>
          <dl>
            <dt>究極のネットキャッシュ</dt>
            <dd>{formatYen(m.netCashUltimate)}</dd>
            {m.netCashAsOf && (
              <>
                <dt>現金の時点</dt>
                <dd>{m.netCashAsOf} 時点の現金</dd>
              </>
            )}
            <dt>ネットキャッシュ比率</dt>
            <dd>{fmt(m.netCashRatio)}</dd>
            <dt>判定</dt>
            <dd>{m.kiyoharaLevel ?? "-"}</dd>
            <dt>警告フラグ</dt>
            <dd>{m.flags.length > 0 ? m.flags.join("、") : "なし"}</dd>
          </dl>
        </>
      )}

      <h2>EDINET の指標{edinet ? `（${edinet.metricDate}）` : ""}</h2>
      {!edinet ? (
        <p>まだ EDINET の指標がありません</p>
      ) : (
        <dl>
          <dt>現実的なネットキャッシュ</dt>
          <dd>{edinet.ncRealistic}</dd>
          {edinet.netCashAsOf && (
            <>
              <dt>現金の時点</dt>
              <dd>{edinet.netCashAsOf} 時点の現金</dd>
            </>
          )}
          <dt>現実的なネットキャッシュ比率</dt>
          <dd>{edinet.ncRatioRealistic}</dd>
          <dt>修正 PER</dt>
          <dd>{edinet.adjustedPer}</dd>
          <dt>清原流の判定</dt>
          <dd>{edinet.kiyoharaLevel}</dd>
          <dt>棚卸資産の比率</dt>
          <dd>{edinet.inventoryRatio}</dd>
          <dt>オーナー経営の度合い</dt>
          <dd>{edinet.ownerRatio}</dd>
          <dt>注意の印</dt>
          <dd>{edinet.flags.length > 0 ? edinet.flags.join("、") : "なし"}</dd>
          <dt>計算に使った書類</dt>
          <dd>
            <small>
              {edinet.balanceDocId} / {edinet.holdersDocId}
            </small>
          </dd>
        </dl>
      )}

      <h2>大株主{holders ? `（${holders.asOf} 時点）` : ""}</h2>
      {!holders ? (
        <p>まだ大株主のデータがありません</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>順位</th>
              <th>名前</th>
              <th>持株数</th>
              <th>割合</th>
              <th>役員</th>
            </tr>
          </thead>
          <tbody>
            {holders.rows.map((h) => (
              <tr key={`${h.rank}-${h.name}`}>
                <td>{h.rank}</td>
                <td>{h.name}</td>
                <td>{h.shares}</td>
                <td>{h.ratio}</td>
                <td>{h.isOfficer ? `役員${h.officerTitle ? `（${h.officerTitle}）` : ""}` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>大量保有報告</h2>
      {holdings.length === 0 ? (
        <p>大量保有報告はありません</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>提出日</th>
              <th>提出者</th>
              <th>割合</th>
              <th>前回の割合</th>
              <th>保有目的</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {holdings.map((h) => (
              <tr key={h.docId}>
                <td>{h.filedDate}</td>
                <td>{h.filerName}</td>
                <td>{h.ratio}</td>
                <td>{h.ratioPrev}</td>
                <td>{h.purpose}</td>
                <td>{h.isActivist ? "アクティビスト" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>公開買付（TOB）</h2>
      {tobDocs.length === 0 ? (
        <p>公開買付の書類はありません</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>提出日</th>
              <th>書類種別</th>
              <th>提出者</th>
              <th>書類の説明</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {tobDocs.map((t) => (
              <tr key={t.docId}>
                <td>{t.submittedDate}</td>
                <td>
                  <a href={t.url} target="_blank" rel="noopener noreferrer">
                    {t.docTypeLabel}
                  </a>
                </td>
                <td>{t.filerName}</td>
                <td>{t.description}</td>
                <td>{t.withdrawn ? "取下げ" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>短期見通し</h2>
      <h3>答え合わせ前</h3>
      {d.pending.length === 0 ? (
        <p>ありません</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>時間軸</th>
              <th>期日</th>
              <th>想定レンジ</th>
            </tr>
          </thead>
          <tbody>
            {d.pending.map((f) => (
              <tr key={`${f.horizon}-${f.dueDate}`}>
                <td>{HORIZON_LABELS[f.horizon] ?? f.horizon}</td>
                <td>{f.dueDate}</td>
                <td>
                  {f.rangeLow ?? "-"} 〜 {f.rangeHigh ?? "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>的中率（答え合わせ済み）</h3>
      {d.stats.length === 0 ? (
        <p>まだありません</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>時間軸</th>
              <th>件数</th>
              <th>的中率</th>
            </tr>
          </thead>
          <tbody>
            {d.stats.map((s) => (
              <tr key={s.horizon}>
                <td>{HORIZON_LABELS[s.horizon] ?? s.horizon}</td>
                <td>{s.total}</td>
                <td>{(s.hitRate * 100).toFixed(0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
