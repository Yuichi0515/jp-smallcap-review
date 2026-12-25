import { type BacktestResults, type BacktestRow, type BacktestStatus, formatResult } from "./load";

export const STATUS_LABELS: Record<BacktestStatus, string> = {
  requested: "待ち",
  running: "実行中",
  done: "完了",
  failed: "失敗",
};

export const PENDING_MESSAGE = "15 分ほどで終わります。終わると通知が届きます";

export const HORIZONS = ["5", "10", "20"] as const;

export type ResultTableRow = {
  period: "調整用" | "確認用";
  horizon: string;
  count: string;
  avgReturn: string;
  winRate: string;
  avgExcess: string;
  avgExcessUniverse: string;
  avgMaxDrawdown: string;
  worstMaxDrawdown: string;
};

/** 状態の表示名。 */
export function statusLabel(status: BacktestStatus): string {
  return STATUS_LABELS[status];
}

/** 待ちか実行中の行があるか。 */
export function hasPending(rows: readonly Pick<BacktestRow, "status">[]): boolean {
  return rows.some((r) => r.status === "requested" || r.status === "running");
}

/** 結果を、調整用と確認用それぞれの 5・10・20 日の表の行にする。無い日数は「—」。 */
export function buildResultRows(results: BacktestResults | null): ResultTableRow[] {
  if (!results) return [];
  const rows: ResultTableRow[] = [];
  const periods = [
    ["調整用", results.train],
    ["確認用", results.test],
  ] as const;
  for (const [period, data] of periods) {
    for (const h of HORIZONS) {
      const r = data?.horizons?.[h];
      rows.push({
        period,
        horizon: `${h} 日`,
        count: r ? String(r.count) : "—",
        avgReturn: formatResult(r?.avg_return, "percent"),
        winRate: formatResult(r?.win_rate, "rate"),
        avgExcess: formatResult(r?.avg_excess, "percent"),
        avgExcessUniverse: formatResult(r?.avg_excess_universe, "percent"),
        avgMaxDrawdown: formatResult(r?.avg_max_drawdown, "percent"),
        worstMaxDrawdown: formatResult(r?.worst_max_drawdown, "percent"),
      });
    }
  }
  return rows;
}
