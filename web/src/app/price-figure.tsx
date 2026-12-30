import { rulerPositions, sparkline } from "@/lib/home/figure";
import { formatPrice, formatProfit } from "@/lib/home/format";
import type { HoldingRow } from "@/lib/home/load";
import styles from "./home.module.css";

/** 損益の額と率。利益は緑、損失は赤。 */
export function ProfitText({ h }: { h: HoldingRow }) {
  const [yen, rate] = formatProfit(h.profit.profitYen, h.profit.profitRate).split("（");
  const tone = (h.profit.profitYen ?? 0) < 0 ? styles.loss : styles.gain;
  return (
    <div className={`${styles.profit} ${tone}`}>
      {yen}
      <small>{rate?.replace("）", "")}</small>
    </div>
  );
}

/** 直近の終値（古い順）の折れ線。購入株価があれば点線で出す。 */
export function PriceChart({ closes, entry, height }: { closes: number[]; entry: number | null; height: number }) {
  const line = sparkline(closes, entry);
  if (!line) return <small>株価の記録がまだありません</small>;
  return (
    <svg
      viewBox="0 0 100 100"
      width="100%"
      height={height}
      preserveAspectRatio="none"
      role="img"
      aria-label={`直近 ${closes.length} 営業日の終値`}
    >
      {line.entryY !== null ? <line className={styles.entryLine} x1="0" x2="100" y1={line.entryY} y2={line.entryY} /> : null}
      <polyline className={styles.closeLine} points={line.points} />
    </svg>
  );
}

/** 損切りから目標までの間で、現在値がどこにあるかを示す。 */
export function PriceRuler({ holding: h, big = false }: { holding: HoldingRow; big?: boolean }) {
  const { stop, entry, close, target } = h;
  const pos = stop !== null && entry !== null && close !== null ? rulerPositions({ stop, entry, close, target }) : null;
  if (!pos || close === null || entry === null) return <small>購入株価か現在値が無いため、位置を出せません</small>;
  const left = Math.min(pos.entry, pos.close);
  // 購入株価の文字は印の下に置く。左右の文字と重ならない範囲に収める。
  const entryLabel = Math.min(target === null ? 45 : 65, Math.max(35, pos.entry));
  return (
    <div className={`${styles.ruler} ${big ? styles.big : ""} ${close < entry ? styles.loss : styles.gain}`}>
      {/* 端に近いときも文字がはみ出さないよう、位置と同じ割合だけ左にずらす */}
      <strong style={{ left: `${pos.close}%`, transform: `translateX(-${pos.close}%)` }}>{formatPrice(close)}</strong>
      <div className={styles.track} aria-hidden="true">
        <i className={styles.bar} style={{ left: `${left}%`, width: `${Math.abs(pos.entry - pos.close)}%` }} />
        <i className={styles.entry} style={{ left: `${pos.entry}%` }} />
        <i className={styles.dot} style={{ left: `${pos.close}%` }} />
      </div>
      <div className={styles.labels}>
        <span>損切り {formatPrice(Math.round(stop!))}</span>
        <span style={{ left: `${entryLabel}%` }}>購入 {formatPrice(entry)}</span>
        <span>{target === null ? "目標はまだありません" : `目標 ${formatPrice(target)}`}</span>
      </div>
    </div>
  );
}
