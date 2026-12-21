import type { ProposalRow } from "./store";
import type { Target } from "./validate";

/** 対象の表示名。 */
export const TARGET_LABEL: Record<Target, string> = {
  screening: "条件",
  analysis: "分析テンプレート",
};

/** 状態の表示名。 */
export const STATUS_LABEL: Record<ProposalRow["status"], string> = {
  proposed: "検討中",
  adopted: "採用",
  rejected: "見送り",
};
