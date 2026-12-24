import type { HoldingRow } from "@/lib/home/load";
import { stockLabel } from "@/lib/stocks/label";
import { STATUS_LABELS, type HypothesisStatus } from "@/lib/hypotheses/load";

export type SummaryHypothesis = {
  code: string;
  name: string | null;
  status: HypothesisStatus;
  excerpt: string;
  createdDate: string;
};

export const PROMPT_HEADER = [
  "あなたは日本の小型株の投資記録を一緒に振り返るアシスタントです。",
  "次の週次の記録だけをもとに分析してください。「以前の会話によると」のような前置きは書かず、この文章に無いことは推測だと明記してください。",
  "うまくいった点、外れた点、次の週に見直すとよい点を、短く箇条書きで答えてください。",
].join("\n");

function pct(v: number | null): string {
  return v === null ? "-" : `${(v * 100).toFixed(1)}%`;
}

/** 期間内（両端を含む）に作った仮説だけを残す。 */
export function inPeriod<T extends { createdDate: string }>(
  rows: T[],
  start: string,
  end: string,
): T[] {
  return rows.filter((r) => r.createdDate >= start && r.createdDate <= end);
}

/** claude.ai に貼って分析するための文章を作る。 */
export function buildSummary(input: {
  periodStart: string;
  periodEnd: string;
  body: string | null;
  hypotheses: SummaryHypothesis[];
  holdings: HoldingRow[];
}): string {
  const lines: string[] = [
    PROMPT_HEADER,
    "",
    `## 期間: ${input.periodStart} 〜 ${input.periodEnd}`,
    "",
    "## 振り返り（自分の記録）",
    input.body?.trim() || "（未記入）",
    "",
    "## 仮説（状態）",
  ];
  if (input.hypotheses.length === 0) lines.push("- なし");
  for (const h of input.hypotheses) {
    lines.push(`- ${stockLabel(h.name, h.code)}（${STATUS_LABELS[h.status]}）: ${h.excerpt}`);
  }
  lines.push("", "## 保有（損切り・目標までの距離）");
  if (input.holdings.length === 0) lines.push("- なし");
  for (const h of input.holdings) {
    const d = h.distance;
    if (!d) {
      lines.push(`- ${stockLabel(h.name, h.code)}: 現在値または損切りラインが無く、距離は計算できません`);
      continue;
    }
    const state = d.stopBroken
      ? "（損切りライン割れ）"
      : d.nearStop
        ? "（損切り接近）"
        : d.targetReached
          ? "（目標到達）"
          : "";
    lines.push(
      `- ${stockLabel(h.name, h.code)}: 損切りまで ${pct(d.stopDistance)}、目標まで ${pct(d.targetDistance)}${state}`,
    );
  }
  return lines.join("\n");
}
