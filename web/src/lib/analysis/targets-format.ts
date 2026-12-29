import { CANDIDATE_STRATEGY_LABELS } from "../candidates/load";
import { formatScore } from "../candidates/format";
import type { ExcludeReason, TargetPick } from "./targets";

export const EXCLUDE_REASON_LABELS: Record<ExcludeReason, string> = {
  holding: "保有中",
  analyzed: "最近分析済み",
  warning: "警告フラグあり",
  tob: "公開買付の書類あり",
};

/** 選ばれた戦略・順位・スコアの表示。例:「合流 1 位 88.2 点」 */
export function formatPick(p: TargetPick): string {
  return `${CANDIDATE_STRATEGY_LABELS[p.strategy]} ${p.rank} 位 ${formatScore(p.score)} 点`;
}

/** 外した理由を「、」でつないだ文字列にする。 */
export function formatExcludeReasons(reasons: readonly ExcludeReason[]): string {
  return reasons.map((r) => EXCLUDE_REASON_LABELS[r] ?? r).join("、");
}

/** 銘柄ページの AI 分析レポートの節へのリンク。 */
export function analysisHref(code: string): string {
  return `/stocks/${encodeURIComponent(code)}#analysis`;
}
