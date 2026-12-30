// ホームのグラフとスライダーの位置の計算（純粋な関数）。単位はどれも 0〜100。

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 10) / 10;

export type RulerPositions = { entry: number; close: number };

/**
 * 損切りラインを左端、目標を右端としたときの、購入株価と現在値の位置。
 * 目標が無ければ、購入株価と現在値の高い方より少し上を右端にする。
 * 範囲の外の値は端に寄せる。幅が作れなければ null。
 */
export function rulerPositions(v: {
  stop: number;
  entry: number;
  close: number;
  target: number | null;
}): RulerPositions | null {
  const top = Math.max(v.entry, v.close);
  const right = v.target ?? top + (top - v.stop) * 0.1;
  if (!(right > v.stop)) return null;
  const at = (x: number) => round(clamp(((x - v.stop) / (right - v.stop)) * 100));
  return { entry: at(v.entry), close: at(v.close) };
}

/** 終値（古い順）の折れ線と、購入株価の線の高さ。終値が 2 つ未満なら null。 */
export function sparkline(closes: number[], entry: number | null) {
  if (closes.length < 2) return null;
  const all = entry === null ? closes : [...closes, entry];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const y = (v: number) => (max === min ? 50 : round(94 - (88 * (v - min)) / (max - min)));
  const points = closes.map((c, i) => `${round((100 * i) / (closes.length - 1))},${y(c)}`).join(" ");
  return { points, entryY: entry === null ? null : y(entry) };
}
