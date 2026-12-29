// claude.ai に貼る「分析用の文章」のうち、会社のデータと資金の条件を組み立てる（純粋な関数。DB には触らない）。
// 同じ入力なら同じ文章になる。
import { formatMergedReasons, formatYen } from "../candidates/format";
import { CANDIDATE_STRATEGY_LABELS } from "../candidates/load";
import { STATUS_LABELS, type HypothesisStatus } from "../hypotheses/load";
import { calcPlan, type Holding, PLAN_DEFAULTS } from "../plan/calc";
import type { ChartPoint } from "../stocks/chart";
import type { EdinetView } from "../stocks/edinet";
import type { LargeHoldingView, ShareholdersView } from "../stocks/holders";
import type { StockMetrics } from "../stocks/load";
import type { TobDocView } from "../stocks/tob";
import type { TargetPick } from "./targets";

export const UNKNOWN = "不明";
export const PRICE_DAYS = 20;
export const HYPOTHESIS_LIMIT = 5;

export type PromptHypothesis = { body: string; status: HypothesisStatus; createdDate: string };

export type PromptCompany = {
  code: string;
  name: string | null;
  picks: TargetPick[];
  metrics: StockMetrics | null;
  edinet: EdinetView | null;
  /** 合流の選定理由（candidates.reasons）。無ければ null */
  mergedReasons: unknown;
  shareholders: ShareholdersView | null;
  largeHoldings: LargeHoldingView[];
  tobDocs: TobDocView[];
  /** 終値（並びは問わない。日付の新しい順に 20 件を使う） */
  prices: ChartPoint[];
  hypotheses: PromptHypothesis[];
};

export type PlanInput = {
  /** 終値（並びは問わない。最新の終値を購入価格の目安にする） */
  prices: ChartPoint[];
  holdings: Holding[];
  capital?: number;
  maxPositions?: number;
};

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const num = (v: number | null | undefined, unit: string, digits: number): string =>
  isNum(v) ? `${v.toFixed(digits)}${unit}` : UNKNOWN;
const pct = (v: unknown): string => (isNum(v) ? `${(v * 100).toFixed(2)}%` : UNKNOWN);
const yen = (v: number | null | undefined): string => (isNum(v) ? formatYen(v) : UNKNOWN);
const txt = (v: string | null | undefined): string =>
  v === null || v === undefined || v === "" || v === "-" ? UNKNOWN : v;
const list = (v: readonly string[]): string => (v.length ? v.join("、") : "なし");
const grouped = (n: number): string => n.toLocaleString("ja-JP");

const FUTURE_ITEMS = [
  ["listed_years", "上場年数"],
  ["founder_active", "創業社長"],
  ["owner_ratio", "経営幹部の持株"],
  ["average_age", "平均年齢"],
  ["uptrend", "上昇トレンドの判定"],
] as const;

type FutureReason = { value: unknown; result: string };

function futureReasons(reasons: unknown): Map<string, FutureReason> {
  const out = new Map<string, FutureReason>();
  if (!Array.isArray(reasons)) return out;
  for (const r of reasons) {
    if (typeof r !== "object" || r === null) continue;
    const { kind, metric, value, result } = r as Record<string, unknown>;
    if (kind === "future" && typeof metric === "string") {
      out.set(metric, { value, result: typeof result === "string" ? result : UNKNOWN });
    }
  }
  return out;
}

function futureValue(metric: string, value: unknown): string {
  if (value === null || value === undefined) return UNKNOWN;
  if (metric === "founder_active") {
    return value === true ? "はい" : value === false ? "いいえ" : UNKNOWN;
  }
  if (metric === "uptrend") {
    const v = value as { ma_gap_25d?: unknown; position_52w?: unknown };
    return `25 日線との差 ${pct(v.ma_gap_25d)}、52 週の位置 ${pct(v.position_52w)}`;
  }
  if (!isNum(value)) return UNKNOWN;
  if (metric === "listed_years") return `${value.toFixed(1)} 年`;
  if (metric === "owner_ratio") return pct(value);
  return `${value.toFixed(1)} 歳`;
}

function futureLines(reasons: unknown): string[] {
  const found = futureReasons(reasons);
  return FUTURE_ITEMS.map(([metric, label]) => {
    const f = found.get(metric);
    return `- ${label}: ${f ? futureValue(metric, f.value) : UNKNOWN}（判定: ${f ? f.result : UNKNOWN}）`;
  });
}

function metricLines(m: StockMetrics | null): string[] {
  if (!m) return [`- 指標: ${UNKNOWN}`];
  return [
    `- 指標の日付: ${m.metricDate}`,
    `- 時価総額: ${yen(m.marketCap)}`,
    `- PER: ${num(m.per, " 倍", 2)}、PBR: ${num(m.pbr, " 倍", 2)}、PSR: ${num(m.psr, " 倍", 2)}`,
    `- 配当利回り: ${pct(m.dividendYield)}、配当性向: ${pct(m.payoutRatio)}`,
    `- 売上成長: ${pct(m.growthRate)}、営業利益成長: ${pct(m.opGrowth)}`,
    `- 20 日平均売買代金: ${yen(m.avgTurnover20d)}`,
    `- 温度: ${txt(m.temperature)}、52 週の位置: ${pct(m.position52w)}`,
    `- ネットキャッシュ: ${yen(m.netCashUltimate)}、ネットキャッシュ比率: ${pct(m.netCashRatio)}`,
    `- 清原流の水準: ${txt(m.kiyoharaLevel)}`,
    `- 警告: ${list(m.flags)}`,
  ];
}

function edinetLines(e: EdinetView | null): string[] {
  if (!e) return [`- EDINET の指標: ${UNKNOWN}`];
  return [
    `- EDINET の指標の日付: ${e.metricDate}`,
    `- 現実的なネットキャッシュ: ${txt(e.ncRealistic)}（比率 ${txt(e.ncRatioRealistic)}）`,
    `- 調整後 PER: ${txt(e.adjustedPer)}、清原流の水準: ${txt(e.kiyoharaLevel)}`,
    `- 棚卸資産比率: ${txt(e.inventoryRatio)}、自己資本比率: ${txt(e.ownerRatio)}`,
    `- EDINET の警告: ${list(e.flags)}`,
  ];
}

const newestFirst = (prices: ChartPoint[]): ChartPoint[] =>
  [...prices].sort((a, b) => b.date.localeCompare(a.date));

function closeLines(prices: ChartPoint[]): string[] {
  const last = newestFirst(prices).slice(0, PRICE_DAYS).reverse();
  return last.length ? last.map((p) => `- ${p.date}: ${p.close}円`) : [`- ${UNKNOWN}`];
}

export function buildCompanySection(c: PromptCompany): string {
  const picks = c.picks.length
    ? c.picks.map((p) => `${CANDIDATE_STRATEGY_LABELS[p.strategy]} ${p.rank} 位（スコア ${p.score}）`)
    : [UNKNOWN];
  const mergedReason = c.mergedReasons ? formatMergedReasons(c.mergedReasons) : "";
  const holders = c.shareholders?.rows.length
    ? c.shareholders.rows.map(
        (r) =>
          `- ${r.rank} 位 ${r.name}: ${r.shares}（${r.ratio}）${r.officerTitle ? `、${r.officerTitle}` : ""}`,
      )
    : [`- ${UNKNOWN}`];
  const large = c.largeHoldings.length
    ? c.largeHoldings.map(
        (h) =>
          `- ${h.filedDate} ${h.filerName}: ${h.ratio}（前回 ${h.ratioPrev}）、目的: ${txt(h.purpose)}${h.isActivist ? "、物言う株主" : ""}`,
      )
    : ["- なし"];
  const tob = c.tobDocs.length
    ? c.tobDocs.map(
        (t) =>
          `- ${t.submittedDate} ${t.docTypeLabel}（${t.filerName}）${t.withdrawn ? "、取下げ" : ""}`,
      )
    : ["- なし"];
  const hyps = [...c.hypotheses]
    .sort((a, b) => b.createdDate.localeCompare(a.createdDate))
    .slice(0, HYPOTHESIS_LIMIT)
    .map(
      (h) => `- ${h.createdDate}（${STATUS_LABELS[h.status]}）${h.body.replace(/\s+/g, " ").trim()}`,
    );
  return [
    "## 会社のデータ",
    `- 会社名: ${txt(c.name)}`,
    `- コード: ${c.code}`,
    `- 選ばれた戦略: ${picks.join("、")}`,
    ...(mergedReason ? [`- 合流の選定理由: ${mergedReason}`] : []),
    "",
    "### 指標",
    ...metricLines(c.metrics),
    "",
    "### EDINET",
    ...edinetLines(c.edinet),
    "",
    "### 将来性",
    ...futureLines(c.mergedReasons),
    "",
    `### 大株主${c.shareholders ? `（${c.shareholders.asOf} 時点）` : ""}`,
    ...holders,
    "",
    "### 大量保有報告",
    ...large,
    "",
    "### 公開買付",
    ...tob,
    "",
    `### 直近 ${PRICE_DAYS} 営業日の終値`,
    ...closeLines(c.prices),
    "",
    `### 過去の仮説（新しい順に ${HYPOTHESIS_LIMIT} 件まで）`,
    ...(hyps.length ? hyps : ["- なし"]),
  ].join("\n");
}

export function buildPlanSection(i: PlanInput): string {
  const capital = i.capital ?? PLAN_DEFAULTS.capital;
  const maxPositions = i.maxPositions ?? PLAN_DEFAULTS.maxPositions;
  const entry = newestFirst(i.prices)[0]?.close ?? 0;
  const plan = calcPlan(
    { entry, holdings: i.holdings, avgVol: null, target: null },
    { capital, maxPositions },
  );
  return [
    "## 資金の条件",
    `- 資金: ${grouped(capital)}円`,
    `- 同時保有の上限: ${maxPositions} 銘柄`,
    `- 今の保有数: ${i.holdings.length} 銘柄${plan.canAdd ? "" : "（上限に達している）"}`,
    `- 残りの資金: ${grouped(plan.remaining)}円`,
    `- この会社に使える予算: ${grouped(plan.budget)}円${plan.canAdd ? "" : "（上限に達しているので追加できない）"}`,
    `- 損切りの上限: 取得価格から ${Math.round(PLAN_DEFAULTS.stopLossPct * 100)}% 下`,
  ].join("\n");
}
