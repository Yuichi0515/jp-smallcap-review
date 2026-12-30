import { formatYen } from "@/lib/candidates/format";
import type { loadEdinetMetrics } from "@/lib/stocks/edinet";
import type { StockMetrics } from "@/lib/stocks/load";
import styles from "./stock.module.css";

const pct = (v: number | null, sign = false) =>
  v === null ? "-" : `${sign && v > 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;

/** まず見る 6 つの数字。残りの指標は下の節に出す。 */
export function KeyNumbers({
  m,
  edinet,
}: {
  m: StockMetrics | null;
  edinet: Awaited<ReturnType<typeof loadEdinetMetrics>>;
}) {
  if (!m) return null;
  const items = [
    ["時価総額", formatYen(m.marketCap), `売買代金 ${formatYen(m.avgTurnover20d)}`],
    ["PER", m.per?.toFixed(2) ?? "-", `現金を除くと ${edinet?.adjustedPer ?? "-"}`],
    ["ネットキャッシュ比率", m.netCashRatio?.toFixed(2) ?? "-", m.netCashAsOf ? `${m.netCashAsOf} 時点の現金` : ""],
    ["売上の伸び", pct(m.growthRate, true), `営業利益 ${pct(m.opGrowth, true)}`],
    ["配当利回り", pct(m.dividendYield), `配当性向 ${pct(m.payoutRatio)}`],
    ["オーナーの持ち株", edinet?.ownerRatio ?? "-", ""],
  ];
  return (
    <section>
      <h2>まず見る数字</h2>
      <dl className={styles.numbers}>
        {items.map(([label, value, note]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <strong>{value}</strong>
              <small>{note}</small>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
