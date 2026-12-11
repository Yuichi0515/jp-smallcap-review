import type { Strategy } from "@/lib/candidates/load";
import { screen, type Candidate, type ScreeningParams, type StockRow } from "@/lib/screening/rules";

export type Preview = {
  /** 条件を満たした銘柄の数（top_n で切る前）。 */
  hitCount: number;
  /** top_n 件までの候補（スコア順）。 */
  candidates: Candidate[];
};

export type PreviewDiff = {
  /** 新しい条件で候補に入り、有効な版では入っていない銘柄。 */
  entered: string[];
  /** 有効な版では候補だが、新しい条件では外れる銘柄。 */
  left: string[];
};

/** 条件を当てた該当数と候補一覧を作る。DB には触らない。 */
export function buildPreview(
  strategy: Strategy,
  rows: readonly StockRow[],
  params: ScreeningParams,
): Preview {
  const topN = params[strategy].top_n;
  const all = screen(rows, {
    ...params,
    [strategy]: { ...params[strategy], top_n: Number.MAX_SAFE_INTEGER },
  })[strategy];
  return { hitCount: all.length, candidates: all.slice(0, topN) };
}

/** 新しい条件と有効な版の候補を比べ、新しく入る銘柄と外れる銘柄を返す（コード順）。 */
export function diffCandidates(next: Candidate[], active: Candidate[]): PreviewDiff {
  const a = new Set(active.map((c) => c.code));
  const n = new Set(next.map((c) => c.code));
  return {
    entered: [...n].filter((c) => !a.has(c)).sort(),
    left: [...a].filter((c) => !n.has(c)).sort(),
  };
}

/** 新しい条件と有効な版の条件を同じ入力に当てて、プレビューと入れ替わりを返す。 */
export function previewChange(
  strategy: Strategy,
  rows: readonly StockRow[],
  next: ScreeningParams,
  active: ScreeningParams,
): Preview & PreviewDiff {
  const p = buildPreview(strategy, rows, next);
  const base = buildPreview(strategy, rows, active);
  return { ...p, ...diffCandidates(p.candidates, base.candidates) };
}
