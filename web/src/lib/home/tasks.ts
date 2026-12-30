import type { TargetCompany } from "@/lib/analysis/targets";
import { analysisHref } from "@/lib/analysis/targets-format";
import { stockLabel } from "@/lib/stocks/label";
import { formatPrice } from "./format";
import type { HoldingRow } from "./load";

export type Task = { title: string; detail: string; href: string; action: string; urgent: boolean };

/** 急ぎの順。損切り割れ、損切り接近、目標到達、その他。 */
function urgency(h: HoldingRow): number {
  if (h.distance?.stopBroken) return 0;
  if (h.distance?.nearStop) return 1;
  return h.distance?.targetReached ? 2 : 3;
}

/** 急ぎの銘柄を上にする。同じ急ぎ度なら元の順のまま。 */
export function sortByUrgency(holdings: HoldingRow[]): HoldingRow[] {
  return [...holdings].sort((a, b) => urgency(a) - urgency(b));
}

/** 銘柄の今の状態を短い文にする。計算できなければ null。 */
export function holdingStatus(h: HoldingRow): string | null {
  const d = h.distance;
  if (!d) return null;
  if (d.stopBroken) return "損切りラインを割っています";
  if (d.nearStop) return `損切りまで ${(d.stopDistance * 100).toFixed(1)}%`;
  if (d.targetReached) return `目標の ${formatPrice(h.target)}に届きました`;
  return d.targetDistance === null ? null : `目標まで ${(d.targetDistance * 100).toFixed(1)}%`;
}

/** 今日やること。売るかどうかの判断、会社の分析、通知の順に並べる。 */
export function buildTasks(holdings: HoldingRow[], targets: TargetCompany[], unread: number): Task[] {
  const tasks: Task[] = sortByUrgency(holdings)
    .filter((h) => urgency(h) < 3)
    .map((h) => ({
      title: `${stockLabel(h.name, h.code)}を売るか決める`,
      detail: holdingStatus(h) ?? "",
      href: h.hypothesis ? `/hypotheses/${h.hypothesis.id}` : `/stocks/${encodeURIComponent(h.code)}`,
      action: h.hypothesis ? "計画を見る" : "銘柄を見る",
      urgent: urgency(h) < 2,
    }));
  if (targets.length > 0) {
    tasks.push({
      title: `候補の ${targets.length} 社を分析する`,
      detail: targets.map((t) => stockLabel(t.name, t.code)).join("、"),
      href: targets.length === 1 ? analysisHref(targets[0].code) : "/candidates",
      action: "分析へ進む",
      urgent: false,
    });
  }
  if (unread > 0) {
    tasks.push({
      title: `通知を ${unread} 件読む`,
      detail: "まだ読んでいないお知らせ",
      href: "/notifications",
      action: "通知を読む",
      urgent: false,
    });
  }
  return tasks;
}
