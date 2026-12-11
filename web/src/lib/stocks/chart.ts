export type ChartPoint = { date: string; close: number };

export type ChartGeometry = {
  /** SVG の polyline の points 属性にそのまま使える文字列 */
  points: string;
  min: number;
  max: number;
  count: number;
};

/**
 * 終値の並び（古い順）を SVG の座標に変換する。
 * x は左右の余白を除いた幅に等間隔、y は値が大きいほど上（SVG は下向きが正なので反転）。
 * 点が無ければ null。点が 1 つなら中央に置く。最小と最大が同じなら縦の中央に置く。
 */
export function computeChartGeometry(
  points: ChartPoint[],
  width: number,
  height: number,
  padding = 8,
): ChartGeometry | null {
  if (points.length === 0) return null;
  const closes = points.map((p) => p.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const innerW = width - padding * 2;
  const innerH = height - padding * 2;
  const coords = points.map((p, i) => {
    const x = points.length === 1 ? width / 2 : padding + (innerW * i) / (points.length - 1);
    const y = max === min ? height / 2 : padding + innerH * (1 - (p.close - min) / (max - min));
    return `${round(x)},${round(y)}`;
  });
  return { points: coords.join(" "), min, max, count: points.length };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
