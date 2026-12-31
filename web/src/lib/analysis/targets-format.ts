import { CANDIDATE_STRATEGY_LABELS } from "../candidates/load";
import { formatScore } from "../candidates/format";
import { type ExcludeReason, TARGET_CRITERIA, type TargetPick, type UnmetCriterion } from "./targets";

export const EXCLUDE_REASON_LABELS: Record<ExcludeReason, string> = {
  holding: "保有中",
  analyzed: "最近分析済み",
  warning: "警告フラグあり",
  tob: "公開買付の書類あり",
  split: "株価が急に下がった（株式分割の可能性）",
};

/** 連続日数の表示。読む上限の日数に達していれば「以上」を付ける。 */
export function formatStreak(streak: number): string {
  return streak >= TARGET_CRITERIA.maxStreakDays
    ? `${TARGET_CRITERIA.maxStreakDays} 営業日以上連続`
    : `${streak} 営業日連続`;
}

/** 満たしていないしきい値を「、」でつないだ文字列にする。 */
export function formatUnmet(unmet: readonly UnmetCriterion[], streak: number): string {
  const label: Record<UnmetCriterion, string> = {
    streak: `連続 ${streak} 日（${TARGET_CRITERIA.minStreakDays} 日から）`,
    heat: "熱量がまだ低い",
    profit: "利益の裏付けが足りない",
  };
  return unmet.map((u) => label[u]).join("、");
}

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
