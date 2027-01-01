// 段階に分けた購入計画の計算（純粋な関数。DB には触らない）。
// 定義は web/tests/expected/README.md、期待値は web/tests/expected/buy_plan.json。
import { PLAN_DEFAULTS } from "./calc";

const EPSILON = 1e-9;
const LOT_SIZE = 100;

/** 今すぐ、終値が決めた値段以下になったら、決算を確かめた後 */
export const STEP_WHENS = ["now", "price_below", "after_earnings"] as const;
export type StepWhen = (typeof STEP_WHENS)[number];

export type StepInput = {
  when: StepWhen;
  /** price_below の値段。ほかは null */
  price: number | null;
  /** 予算のうち、この段階で使う割合（0.5 は半分） */
  ratio: number;
};

export type StepsInput = {
  /** 予算（calcPlan の budget） */
  budget: number;
  /** 最新の終値 */
  close: number;
  /** 買ってよい上限の値段 */
  maxPrice: number;
  /** AI が決めた損切りの値段。無ければ null */
  stop: number | null;
  /** 目標価格。無ければ null */
  target: number | null;
  steps: StepInput[];
};

/** over_max: 終値が上限を超えている、below_stop: 損切りライン以下、too_small: 1 株も買えない */
export type SkipReason = "over_max" | "below_stop" | "too_small";

export type PlannedStep = {
  when: StepWhen;
  /** 株数と金額の計算に使う値段 */
  price: number;
  qty: number;
  amount: number;
  /** 指値か成行。成行の price_below は、アプリが終値を見て買いどきを知らせる */
  order: "limit" | "market";
  /** この段階を使わない理由。使うなら null */
  skip: SkipReason | null;
};

export type StepsPlan = {
  steps: PlannedStep[];
  qty: number;
  amount: number;
  /** 平均の取得価格。1 株も買えなければ null */
  avgPrice: number | null;
  stopPrice: number | null;
  /** 損切りしたときの損失（円）と、資金に対する割合 */
  lossYen: number;
  lossOfCapital: number;
  /** 目標までの値上がり幅 ÷ 損切りまでの値下がり幅。目標が無ければ null */
  rewardRisk: number | null;
};

/** 損切りライン。平均の取得価格の −20% が下限で、AI の値がそれより高く、平均より安いときだけ AI の値を使う。 */
function stopFor(avg: number, aiStop: number | null, stopLossPct: number): number {
  const floor = avg * (1 - stopLossPct);
  return aiStop !== null && aiStop > floor && aiStop < avg ? aiStop : floor;
}

/** 段階ごとの株数と、全部買ったときの平均価格、損切りライン、損失を計算する。 */
export function calcSteps(
  input: StepsInput,
  params: { capital: number; stopLossPct: number } = PLAN_DEFAULTS,
): StepsPlan {
  const { budget, close, maxPrice, stop, target } = input;
  const total = input.steps.reduce((sum, s) => sum + s.ratio, 0);
  let qty = 0;
  let amount = 0;
  // 端数の切り捨てで余ったお金。次の段階に回す
  let rest = 0;
  const steps = input.steps.map((s): PlannedStep => {
    const price =
      s.when === "now" ? close : s.when === "after_earnings" ? maxPrice : Math.min(s.price ?? maxPrice, maxPrice);
    const money = (budget * s.ratio) / Math.max(total, 1) + rest;
    const shares = Math.floor(money / price + EPSILON);
    const n = shares >= LOT_SIZE ? Math.floor(shares / LOT_SIZE) * LOT_SIZE : shares;
    let skip: SkipReason | null = null;
    if (s.when === "now" && close > maxPrice) skip = "over_max";
    else if (qty > 0 && price <= stopFor(amount / qty, stop, params.stopLossPct) + EPSILON) skip = "below_stop";
    else if (n <= 0) skip = "too_small";
    const order = s.when === "price_below" && n >= LOT_SIZE ? "limit" : "market";
    if (skip) return { when: s.when, price, qty: 0, amount: 0, order, skip };
    qty += n;
    amount += n * price;
    rest = money - n * price;
    return { when: s.when, price, qty: n, amount: n * price, order, skip };
  });
  if (qty === 0) {
    return { steps, qty, amount, avgPrice: null, stopPrice: null, lossYen: 0, lossOfCapital: 0, rewardRisk: null };
  }
  const avgPrice = amount / qty;
  const stopPrice = stopFor(avgPrice, stop, params.stopLossPct);
  const lossYen = (avgPrice - stopPrice) * qty;
  return {
    steps,
    qty,
    amount,
    avgPrice,
    stopPrice,
    lossYen,
    lossOfCapital: lossYen / params.capital,
    rewardRisk: target === null ? null : (target - avgPrice) / (avgPrice - stopPrice),
  };
}

/** 「有望」の基準。満たさなくても計画は保存できるが、画面で知らせる。 */
export const PROMISING_CRITERIA = { minConfidence: 3, minRewardRisk: 1.5 } as const;
export type UnmetPromising = "confidence" | "reward_risk";

/** 「有望」の基準のうち、満たしていないものを返す。値が無いときは満たさない。 */
export function unmetPromising(confidence: number | null, rewardRisk: number | null): UnmetPromising[] {
  const out: UnmetPromising[] = [];
  if (confidence === null || confidence < PROMISING_CRITERIA.minConfidence) out.push("confidence");
  if (rewardRisk === null || rewardRisk < PROMISING_CRITERIA.minRewardRisk - EPSILON) out.push("reward_risk");
  return out;
}
