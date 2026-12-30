/** 株価。小数は 2 桁まで。null は「-」。例: 1,234.5円 */
export function formatPrice(v: number | null): string {
  return v === null ? "-" : `${v.toLocaleString("ja-JP", { maximumFractionDigits: 2 })}円`;
}

/** 株数。null は「-」。例: 100株 */
export function formatQty(v: number | null): string {
  return v === null ? "-" : `${v.toLocaleString("ja-JP", { maximumFractionDigits: 6 })}株`;
}

/** 符号。表示する桁に丸めて 0 になるときは付けない。 */
function sign(rounded: number): string {
  return rounded > 0 ? "+" : rounded < 0 ? "-" : "";
}

/** 損益を 1 円単位と率で出す。計算できなければ「-」。例: +6,000円（+15.0%） */
export function formatProfit(yen: number | null, rate: number | null): string {
  if (yen === null || rate === null) return "-";
  const y = Math.round(yen);
  const r = Math.round(rate * 1000) / 10;
  return `${sign(y)}${Math.abs(y).toLocaleString("ja-JP")}円（${sign(r)}${Math.abs(r).toFixed(1)}%）`;
}
