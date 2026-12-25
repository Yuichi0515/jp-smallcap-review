/**
 * 小型株のユニバースと、清原流・遠藤流の候補のスコア。
 *
 * batch/src/jpsc/screening/rules.py の `screen` と同じ結果を出す純粋な関数。
 * DB には触らない。期待値は batch/tests/expected/m2_screening.json を共用する。
 */

export type UniverseParams = {
  max_market_cap: number;
  markets: string[];
  min_close: number;
  min_avg_turnover_20d: number;
  min_price_days: number;
};

export type KiyoharaParams = {
  min_net_cash_ratio: number;
  exclude_flags: string[];
  weights: Record<string, number>;
  top_n: number;
};

export type EndoParams = {
  min_sales_growth: number;
  min_op_growth: number;
  exclude_overheated: boolean;
  weights: Record<string, number>;
  top_n: number;
};

export type ScreeningParams = {
  universe: UniverseParams;
  kiyohara: KiyoharaParams;
  endo: EndoParams;
};

/** 区分ごとに一部だけ指定できる条件セット。 */
export type PartialScreeningParams = {
  [K in keyof ScreeningParams]?: Partial<ScreeningParams[K]>;
};

/** スクリーニングの入力 1 銘柄。値の無い指標は null か省略。 */
export type StockRow = {
  code: string;
  market?: string | null;
  close?: number | null;
  market_cap?: number | null;
  avg_turnover_20d?: number | null;
  price_days?: number | null;
  pbr?: number | null;
  per?: number | null;
  psr?: number | null;
  dividend_yield?: number | null;
  net_cash_ratio?: number | null;
  growth_rate?: number | null;
  op_growth?: number | null;
  temperature?: string | null;
  flags?: string[] | null;
};

export type Reason = { metric: string; value: number | null; points: number };

export type Candidate = { code: string; score: number; reasons: Reason[] };

export type ScreeningResult = {
  universe: string[];
  excluded: Record<string, string>;
  kiyohara: Candidate[];
  endo: Candidate[];
};

export const DEFAULT_PARAMS: ScreeningParams = {
  universe: {
    max_market_cap: 10000000000,
    markets: ["プライム", "スタンダード", "グロース"],
    min_close: 100,
    min_avg_turnover_20d: 10000000,
    min_price_days: 60,
  },
  kiyohara: {
    min_net_cash_ratio: 0.5,
    exclude_flags: ["burning_cash", "op_loss_streak"],
    weights: { net_cash_ratio: 0.5, pbr: 0.3, dividend_yield: 0.2 },
    top_n: 10,
  },
  endo: {
    min_sales_growth: 0.2,
    min_op_growth: 0.0,
    exclude_overheated: true,
    weights: { growth_rate: 0.4, op_growth: 0.3, psr: 0.3 },
    top_n: 10,
  },
};

const HOT = "過熱";
/** 低いほど良い指標。それ以外は高いほど良い。 */
const LOWER_IS_BETTER = new Set(["pbr", "psr", "cash_adjusted_per"]);

/** 区分（universe、kiyohara、endo）ごとに初期値へ上書きした条件セットを返す。 */
export function mergeParams(
  params?: PartialScreeningParams | null,
): ScreeningParams {
  const merged = structuredClone(DEFAULT_PARAMS);
  for (const section of Object.keys(merged) as (keyof ScreeningParams)[]) {
    const values = params?.[section];
    if (values && Object.keys(values).length > 0) {
      Object.assign(merged[section], structuredClone(values));
    }
  }
  return merged;
}

export function isNone(v: unknown): v is null | undefined {
  return v === null || v === undefined;
}

/** ユニバースから除く理由（上から順に判定し、最初に当たったもの）。 */
export function exclusionReason(s: StockRow, p: UniverseParams): string | null {
  if (isNone(s.market_cap) || s.market_cap >= p.max_market_cap) {
    return "market_cap";
  }
  if (isNone(s.market) || !p.markets.includes(s.market)) return "market";
  if (isNone(s.close) || s.close < p.min_close) return "close";
  if (isNone(s.avg_turnover_20d) || s.avg_turnover_20d < p.min_avg_turnover_20d) {
    return "avg_turnover_20d";
  }
  if (isNone(s.price_days) || s.price_days < p.min_price_days) {
    return "price_days";
  }
  if (isNone(s.pbr)) return "pbr";
  return null;
}

function metricValue(r: StockRow, metric: string): number | null {
  const v = (r as Record<string, unknown>)[metric];
  return typeof v === "number" ? v : null;
}

/** 指標ごとの 0〜1 の順位点（値の無い銘柄は含めない）。 */
export function rankPoints(rows: StockRow[], metric: string): Map<string, number> {
  const sign = LOWER_IS_BETTER.has(metric) ? -1 : 1;
  const vals = new Map<string, number>();
  for (const r of rows) {
    const v = metricValue(r, metric);
    if (v !== null) vals.set(r.code, sign * v);
  }
  const n = vals.size;
  const out = new Map<string, number>();
  if (n === 1) {
    for (const code of vals.keys()) out.set(code, 1.0);
    return out;
  }
  const all = [...vals.values()];
  for (const [code, v] of vals) {
    const worse = all.filter((o) => o < v).length;
    const ties = all.filter((o) => o === v).length - 1;
    out.set(code, (worse + ties / 2) / (n - 1));
  }
  return out;
}

export function compareCandidates(a: Candidate, b: Candidate): number {
  if (a.score !== b.score) return b.score - a.score;
  return compareCode(a.code, b.code);
}

export function compareCode(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function score(
  rows: StockRow[],
  weights: Record<string, number>,
  topN: number,
): Candidate[] {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const ranks = new Map<string, Map<string, number>>();
  for (const m of Object.keys(weights)) ranks.set(m, rankPoints(rows, m));
  const cands: Candidate[] = rows.map((r) => {
    const reasons: Reason[] = Object.entries(weights).map(([metric, w]) => {
      const pt = ranks.get(metric)?.get(r.code);
      const points = pt === undefined ? 0 : (100 * w * pt) / total;
      return { metric, value: metricValue(r, metric), points };
    });
    return {
      code: r.code,
      score: reasons.reduce((a, x) => a + x.points, 0),
      reasons,
    };
  });
  cands.sort(compareCandidates);
  return cands.slice(0, topN);
}

function kiyoharaFilter(s: StockRow, p: KiyoharaParams): boolean {
  const ratio = s.net_cash_ratio;
  if (isNone(ratio) || ratio < p.min_net_cash_ratio) return false;
  const flags = s.flags ?? [];
  return !flags.some((f) => p.exclude_flags.includes(f));
}

function endoFilter(s: StockRow, p: EndoParams): boolean {
  const { growth_rate: growth, op_growth: op } = s;
  if (isNone(growth) || growth < p.min_sales_growth) return false;
  if (isNone(op) || op < p.min_op_growth) return false;
  return !(p.exclude_overheated && s.temperature === HOT);
}

/** ユニバースを作り、清原流と遠藤流の候補をスコア順に選ぶ。 */
export function screen(
  stocks: readonly StockRow[],
  params?: PartialScreeningParams | null,
): ScreeningResult {
  const p = mergeParams(params);
  const members: StockRow[] = [];
  const excluded: Record<string, string> = {};
  const sorted = [...stocks].sort((a, b) => compareCode(a.code, b.code));
  for (const s of sorted) {
    const reason = exclusionReason(s, p.universe);
    if (reason) excluded[s.code] = reason;
    else members.push(s);
  }
  const kp = p.kiyohara;
  const ep = p.endo;
  return {
    universe: members.map((s) => s.code),
    excluded,
    kiyohara: score(
      members.filter((s) => kiyoharaFilter(s, kp)),
      kp.weights,
      kp.top_n,
    ),
    endo: score(
      members.filter((s) => endoFilter(s, ep)),
      ep.weights,
      ep.top_n,
    ),
  };
}
