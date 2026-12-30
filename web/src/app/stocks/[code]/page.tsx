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
import { DataTable, Facts, Fold } from "./details";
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

      <h2>くわしく調べる</h2>
      <Fold title="すべての指標" note={m ? `${m.metricDate} 時点` : "まだ指標がありません"}>
        {m ? (
          <Facts
            items={[
              ["時価総額", formatYen(m.marketCap)],
              ["PER", fmt(m.per)],
              ["PBR", fmt(m.pbr)],
              ["PSR", fmt(m.psr)],
              ["配当利回り", pct(m.dividendYield)],
              ["配当性向", pct(m.payoutRatio)],
              ["売上高成長率", pct(m.growthRate)],
              ["営業利益成長率", pct(m.opGrowth)],
              ["20日平均売買代金", formatYen(m.avgTurnover20d)],
              ["市場の体温", m.temperature ?? "-"],
              ["52週レンジ内の位置", pct(m.position52w)],
              ["究極のネットキャッシュ", formatYen(m.netCashUltimate)],
              ["ネットキャッシュ比率", fmt(m.netCashRatio)],
              ["現金の時点", m.netCashAsOf ?? "-"],
              ["清原流の判定", m.kiyoharaLevel ?? "-"],
              ["警告フラグ", m.flags.length > 0 ? m.flags.join("、") : "なし"],
            ]}
          />
        ) : null}
      </Fold>
      <Fold title="EDINET の指標" note={edinet ? `${edinet.metricDate} 時点` : "まだありません"}>
        {edinet ? (
          <Facts
            items={[
              ["現実的なネットキャッシュ", edinet.ncRealistic],
              ["現実的なネットキャッシュ比率", edinet.ncRatioRealistic],
              ["現金の時点", edinet.netCashAsOf ?? "-"],
              ["修正 PER", edinet.adjustedPer],
              ["清原流の判定", edinet.kiyoharaLevel],
              ["棚卸資産の比率", edinet.inventoryRatio],
              ["オーナー経営の度合い", edinet.ownerRatio],
              ["注意の印", edinet.flags.length > 0 ? edinet.flags.join("、") : "なし"],
              ["計算に使った書類", `${edinet.balanceDocId} / ${edinet.holdersDocId}`],
            ]}
          />
        ) : null}
      </Fold>
      <Fold title="大株主" note={holders ? `上位 ${holders.rows.length} 名、${holders.asOf} 時点` : "まだデータがありません"}>
        {holders ? (
          <DataTable
            heads={["順位", "名前", "持株数", "割合", "役員"]}
            rows={holders.rows.map((h) => [
              h.rank,
              h.name,
              h.shares,
              h.ratio,
              h.isOfficer ? `役員${h.officerTitle ? `（${h.officerTitle}）` : ""}` : "",
            ])}
          />
        ) : null}
      </Fold>
      <Fold title="大量保有報告" note={holdings.length > 0 ? `${holdings.length} 件` : "報告はありません"}>
        {holdings.length > 0 ? (
          <DataTable
            heads={["提出日", "提出者", "割合", "前回の割合", "保有目的", "備考"]}
            rows={holdings.map((h) => [
              h.filedDate,
              h.filerName,
              h.ratio,
              h.ratioPrev,
              h.purpose,
              h.isActivist ? "アクティビスト" : "",
            ])}
          />
        ) : null}
      </Fold>
      <Fold title="公開買付（TOB）" note={tobDocs.length > 0 ? `書類が ${tobDocs.length} 件` : "書類はありません"}>
        {tobDocs.length > 0 ? (
          <DataTable
            heads={["提出日", "書類種別", "提出者", "書類の説明", "備考"]}
            rows={tobDocs.map((t) => [
              t.submittedDate,
              <a key={t.docId} href={t.url} target="_blank" rel="noopener noreferrer">
                {t.docTypeLabel}
              </a>,
              t.filerName,
              t.description,
              t.withdrawn ? "取下げ" : "",
            ])}
          />
        ) : null}
      </Fold>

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
