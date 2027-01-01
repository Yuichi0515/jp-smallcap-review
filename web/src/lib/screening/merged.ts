/**
 * 合流戦略（清原流＋遠藤流）の候補の選定。
 *
 * batch/src/jpsc/screening/merged.py の `screen_merged` と同じ結果を出す純粋な関数。
 * 定義は batch/tests/expected/README.md の「合流戦略」。期待値は m7_merged.json を共用する。
 * ユニバースの判定と順位点は rules.ts のものを使い回す。
 */

import {
  compareCandidates,
  compareCode,
  exclusionReason,
  isNone,
  rankPoints,
  type Candidate,
  type Reason,
  type StockRow,
  type UniverseParams,
} from "./rules";

export const MODES = ["required", "penalty", "off"] as const;
export type Mode = (typeof MODES)[number];

export type MergedCondition = {
  mode: Mode;
  min?: number;
  penalty: number;
};

export type FutureItem = {
  points: number;
  max?: number;
  min?: number;
  min_position_52w?: number;
};

export type MergedSection = {
  conditions: Record<string, MergedCondition>;
  future: Record<string, FutureItem>;
  weights: Record<string, number>;
  top_n: number;
};

export type MergedParams = { universe: UniverseParams; merged: MergedSection };

type DeepPartial<T> = { [K in keyof T]?: DeepPartial<T[K]> };

/** 項目ごとに一部だけ指定できる条件セット。 */
export type PartialMergedParams = DeepPartial<MergedParams>;

/** 合流戦略の入力 1 銘柄。値の無い項目は null か省略。 */
export type MergedStockRow = StockRow & {
  ma_gap_25d?: number | null;
  position_52w?: number | null;
  listed_years?: number | null;
  founder_active?: boolean | null;
  owner_ratio?: number | null;
  average_age?: number | null;
};

export type MergedResult = {
  universe: string[];
  cash_adjusted_per: Record<string, number | null>;
  future_score: Record<string, number>;
  unmet: Record<string, string[]>;
  merged: Candidate[];
};

export const DEFAULT_MERGED_PARAMS: MergedParams = {
  universe: {
    max_market_cap: 30000000000,
    markets: ["プライム", "スタンダード", "グロース"],
    min_close: 100,
    min_avg_turnover_20d: 10000000,
    min_price_days: 60,
  },
  merged: {
    conditions: {
      net_cash_ratio: { mode: "penalty", min: 0.0, penalty: 10 },
      growth_rate: { mode: "penalty", min: 0.1, penalty: 10 },
      op_growth: { mode: "penalty", min: 0.0, penalty: 10 },
      per: { mode: "penalty", penalty: 10 },
      burning_cash: { mode: "penalty", penalty: 20 },
      op_loss_streak: { mode: "penalty", penalty: 20 },
      overheated: { mode: "penalty", penalty: 20 },
    },
    future: {
      listed_years: { points: 25, max: 5 },
      founder_active: { points: 25 },
      owner_ratio: { points: 20, min: 0.1 },
      uptrend: { points: 20, min_position_52w: 0.5 },
      average_age: { points: 10, max: 38 },
    },
    weights: {
      cash_adjusted_per: 0.3,
      future_score: 0.3,
      growth_rate: 0.1,
      op_growth: 0.1,
      net_cash_ratio: 0.2,
    },
    top_n: 10,
  },
};

const HOT = "過熱";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function deepUpdate(
  base: Record<string, unknown>,
  over: Record<string, unknown>,
): void {
  for (const [key, value] of Object.entries(over)) {
    const cur = base[key];
    if (isPlainObject(value) && isPlainObject(cur)) deepUpdate(cur, value);
    else base[key] = structuredClone(value);
  }
}

/** 初期値に項目ごとに深く上書きした条件セットを返す。mode が不正ならエラー。 */
export function mergeMergedParams(
  params?: PartialMergedParams | null,
): MergedParams {
  const out = structuredClone(DEFAULT_MERGED_PARAMS);
  if (params) {
    deepUpdate(
      out as unknown as Record<string, unknown>,
      params as unknown as Record<string, unknown>,
    );
  }
  for (const [name, cond] of Object.entries(out.merged.conditions)) {
    if (!(MODES as readonly unknown[]).includes(cond.mode)) {
      throw new Error(
        `mode は ${MODES.join(", ")} のどれか: ${name}=${String(cond.mode)}`,
      );
    }
  }
  return out;
}

function cashAdjustedPer(s: MergedStockRow): number | null {
  const { per, net_cash_ratio: ratio } = s;
  if (isNone(per) || isNone(ratio)) return null;
  return per * (1 - ratio);
}

/** 条件を満たすか。値が無いときは満たさない（体温が無いときは過熱でない）。 */
function conditionMet(
  name: string,
  s: MergedStockRow,
  c: MergedCondition,
): boolean {
  if (
    name === "net_cash_ratio" ||
    name === "growth_rate" ||
    name === "op_growth"
  ) {
    const v = s[name];
    return !isNone(v) && v >= (c.min as number);
  }
  if (name === "per") return !isNone(s.per);
  if (name === "overheated") return s.temperature !== HOT;
  return !(s.flags ?? []).includes(name);
}

/** 将来性の項目の当てはまり。 */
export type FutureResult = "当てはまる" | "当てはまらない" | "不明";

/** チェック（null は値なし）から当てはまりを決める。外れが 1 つでもあれば当てはまらない。 */
function judge(checks: (boolean | null)[]): FutureResult {
  if (checks.includes(false)) return "当てはまらない";
  return checks.includes(null) ? "不明" : "当てはまる";
}

function check<T>(
  v: T | null | undefined,
  test: (x: T) => boolean,
): boolean | null {
  return isNone(v) ? null : test(v);
}

function judgeFutureItem(
  name: string,
  s: MergedStockRow,
  c: FutureItem,
): FutureResult {
  switch (name) {
    case "uptrend":
      return judge([
        check(s.ma_gap_25d, (x) => x > 0),
        check(s.position_52w, (x) => x >= (c.min_position_52w as number)),
      ]);
    case "listed_years":
      return judge([check(s.listed_years, (x) => x <= (c.max as number))]);
    case "founder_active":
      return judge([check(s.founder_active, (x) => x === true)]);
    case "owner_ratio":
      return judge([check(s.owner_ratio, (x) => x >= (c.min as number))]);
    case "average_age":
      return judge([check(s.average_age, (x) => x <= (c.max as number))]);
    default:
      throw new Error(`未知の将来性の項目: ${name}`);
  }
}

export type FutureReason = { kind: "future"; metric: string; value: unknown; result: FutureResult };

/** 将来性の項目ごとの値と当てはまり。形は candidates.reasons の kind = "future" の行と同じ（点数は付けない）。 */
export function futureReasons(s: MergedStockRow, future: Record<string, FutureItem>): FutureReason[] {
  return Object.entries(future).map(([metric, c]) => ({
    kind: "future",
    metric,
    value:
      metric === "uptrend"
        ? { ma_gap_25d: s.ma_gap_25d ?? null, position_52w: s.position_52w ?? null }
        : ((s as Record<string, unknown>)[metric] ?? null),
    result: judgeFutureItem(metric, s, c),
  }));
}

/** 将来性スコア（0〜100）。配点の合計が 0 なら 0。 */
function futureScore(
  s: MergedStockRow,
  future: Record<string, FutureItem>,
): number {
  let total = 0;
  let got = 0;
  for (const [name, c] of Object.entries(future)) {
    total += c.points;
    if (judgeFutureItem(name, s, c) === "当てはまる") got += c.points;
  }
  return total ? (100 * got) / total : 0;
}

function numOrNull(r: object, key: string): number | null {
  const v = (r as Record<string, unknown>)[key];
  return typeof v === "number" ? v : null;
}

/** 合流戦略のユニバースを作り、スコア順に候補を選ぶ。 */
export function screenMerged(
  rows: readonly MergedStockRow[],
  params?: PartialMergedParams | null,
): MergedResult {
  const p = mergeMergedParams(params);
  const mp = p.merged;
  const members = [...rows]
    .sort((a, b) => compareCode(a.code, b.code))
    .filter((s) => !exclusionReason(s, p.universe));

  type Kept = MergedStockRow & {
    cash_adjusted_per: number | null;
    future_score: number;
  };
  const kept: Kept[] = [];
  const unmet: Record<string, string[]> = {};
  const penalties = new Map<string, [string, number][]>();
  for (const s of members) {
    const failed = Object.entries(mp.conditions).filter(
      ([n, c]) => c.mode !== "off" && !conditionMet(n, s, c),
    );
    if (failed.some(([, c]) => c.mode === "required")) continue;
    const hit = failed
      .map(([n, c]): [string, number] => [n, c.penalty])
      .sort((a, b) => compareCode(a[0], b[0]));
    unmet[s.code] = hit.map(([n]) => n);
    penalties.set(s.code, hit);
    kept.push({
      ...s,
      cash_adjusted_per: cashAdjustedPer(s),
      future_score: futureScore(s, mp.future),
    });
  }

  const weights = mp.weights;
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const ranks = new Map<string, Map<string, number>>();
  for (const m of Object.keys(weights)) ranks.set(m, rankPoints(kept, m));
  const cands: Candidate[] = kept.map((r) => {
    const reasons: Reason[] = Object.entries(weights).map(([metric, w]) => {
      const pt = ranks.get(metric)?.get(r.code);
      return {
        metric,
        value: numOrNull(r, metric),
        points: pt === undefined || !total ? 0 : (100 * w * pt) / total,
      };
    });
    for (const [name, penalty] of penalties.get(r.code) ?? []) {
      reasons.push({ metric: name, value: numOrNull(r, name), points: -penalty });
    }
    return {
      code: r.code,
      score: reasons.reduce((a, x) => a + x.points, 0),
      reasons,
    };
  });
  cands.sort(compareCandidates);

  return {
    universe: members.map((s) => s.code),
    cash_adjusted_per: Object.fromEntries(
      kept.map((r) => [r.code, r.cash_adjusted_per]),
    ),
    future_score: Object.fromEntries(kept.map((r) => [r.code, r.future_score])),
    unmet,
    merged: cands.slice(0, mp.top_n),
  };
}
