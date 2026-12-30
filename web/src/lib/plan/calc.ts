// 売買計画と保有の距離の計算（純粋な関数。DB には触らない）。
// 定義は web/tests/expected/README.md、期待値は web/tests/expected/m3_plan.json。

/** 既定値。期待値の defaults と同じ値を 1 か所に置く。 */
export const PLAN_DEFAULTS = {
  /** 資金（円） */
  capital: 200000,
  /** 同時保有の上限（銘柄数） */
  maxPositions: 5,
  /** 損切り（取得価格からの下落率） */
  stopLossPct: 0.2,
  /** 損切り接近（終値が損切りラインの何割以内か） */
  nearStopPct: 0.03,
} as const;

/** 浮動小数点の誤差で境界の判定がぶれないための余裕 */
const EPSILON = 1e-9;

/** 単元株数（100 株） */
const LOT_SIZE = 100;

export type Holding = {
  code: string;
  qty: number;
  avg_cost: number;
};

export type PlanInput = {
  /** 想定エントリー価格 */
  entry: number;
  /** 今の保有 */
  holdings: Holding[];
  /** 20 日平均出来高。無ければ null */
  avgVol: number | null;
  /** 目標価格（任意） */
  target: number | null;
};

export type Plan = {
  /** 1 銘柄の上限（資金と同じ） */
  perPositionBudget: number;
  /** 使っている額 */
  used: number;
  /** 残りの資金（0 未満なら 0） */
  remaining: number;
  /** 追加できるか（保有の銘柄数が上限未満） */
  canAdd: boolean;
  /** 予算 */
  budget: number;
  /** 株数 */
  qty: number;
  /** 損切りライン */
  stopPrice: number;
  /** 金額 */
  amount: number;
  /** リスク額 */
  riskYen: number;
  /** 1 銘柄の許容損失 */
  maxLossPerPosition: number;
  /** 単元未満を含むか */
  oddLot: boolean;
  /** 出来高比。出来高が無ければ null */
  volumeRatio: number | null;
  /** 目標までのリターン。目標が無ければ null */
  targetReturn: number | null;
};

export type PlanParams = {
  capital: number;
  maxPositions: number;
  stopLossPct: number;
};

/** 売買計画の下書きを計算する。 */
export function calcPlan(input: PlanInput, params: Partial<PlanParams> = {}): Plan {
  const { capital, maxPositions, stopLossPct } = { ...PLAN_DEFAULTS, ...params };
  const { entry, holdings, avgVol, target } = input;

  // 1〜2 銘柄に集中する方針のため、同時保有の上限では割らない
  const perPositionBudget = capital;
  const used = holdings.reduce((sum, h) => sum + h.avg_cost * h.qty, 0);
  const remaining = Math.max(capital - used, 0);
  const canAdd = holdings.length < maxPositions;
  const budget = canAdd ? Math.min(perPositionBudget, remaining) : 0;

  const qty = entry > 0 ? Math.floor(budget / entry + EPSILON) : 0;
  const stopPrice = entry * (1 - stopLossPct);
  const amount = entry * qty;
  const riskYen = (entry - stopPrice) * qty;

  return {
    perPositionBudget,
    used,
    remaining,
    canAdd,
    budget,
    qty,
    stopPrice,
    amount,
    riskYen,
    maxLossPerPosition: perPositionBudget * stopLossPct,
    oddLot: qty > 0 && qty % LOT_SIZE !== 0,
    volumeRatio: avgVol !== null && avgVol > 0 ? qty / avgVol : null,
    targetReturn: target !== null && entry > 0 ? target / entry - 1 : null,
  };
}

export type DistanceInput = {
  /** 終値 */
  close: number;
  /** 損切りライン */
  stop: number;
  /** 目標価格（任意） */
  target: number | null;
};

export type Distance = {
  /** 損切りまでの距離。割れていればマイナス */
  stopDistance: number;
  /** 目標までの距離。目標が無ければ null */
  targetDistance: number | null;
  /** 損切り接近（ちょうど 3% と、割れているときも含む） */
  nearStop: boolean;
  /** 損切り割れ */
  stopBroken: boolean;
  /** 目標到達 */
  targetReached: boolean;
};

/** 保有の損切り・目標までの距離を計算する。 */
export function calcDistance(
  input: DistanceInput,
  nearStopPct: number = PLAN_DEFAULTS.nearStopPct,
): Distance {
  const { close, stop, target } = input;
  const stopDistance = (close - stop) / close;
  return {
    stopDistance,
    targetDistance: target !== null ? (target - close) / close : null,
    nearStop: stopDistance <= nearStopPct + EPSILON,
    stopBroken: close < stop,
    targetReached: target !== null && close >= target,
  };
}

export type ProfitInput = {
  /** 取得単価 */
  entry: number | null;
  /** 取得に使った額（取得単価 × 株数） */
  amount: number;
  /** 終値。日足が無ければ null */
  close: number | null;
};

export type Profit = {
  /** 株数。取得単価か額が無ければ null */
  qty: number | null;
  /** 損益（円）。手数料と税金は含まない。計算できなければ null */
  profitYen: number | null;
  /** 損益率。計算できなければ null */
  profitRate: number | null;
};

/** 保有の株数と、終値で見た損益（含み損益）を計算する。 */
export function calcProfit({ entry, amount, close }: ProfitInput): Profit {
  if (entry === null || !(entry > 0) || !(amount > 0)) {
    return { qty: null, profitYen: null, profitRate: null };
  }
  // 額 ÷ 単価の割り算の誤差を消す（単元未満株のため小数 6 桁まで残す）
  const qty = Math.round((amount / entry) * 1e6) / 1e6;
  if (close === null || !(close > 0)) return { qty, profitYen: null, profitRate: null };
  return { qty, profitYen: (close - entry) * qty, profitRate: close / entry - 1 };
}
