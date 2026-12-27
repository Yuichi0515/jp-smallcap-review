import { STATUS_LABELS, type HypothesisStatus } from "@/lib/hypotheses/load";

export type Strategy = "kiyohara" | "endo" | "merged";
export type Verdict = "hit" | "miss" | "partial";

export const STRATEGY_LABEL: Record<Strategy, string> = {
  kiyohara: "清原流",
  endo: "遠藤流",
  merged: "合流",
};

const STRATEGIES: Strategy[] = ["kiyohara", "endo", "merged"];

export const INSTRUCTION =
  "この集計をもとに、条件のしきい値と重みの改善案を 3 つまで出してください。それぞれ、変える値（今 → 案）、理由、副作用（候補が減る・増えるなど）を書いてください。";

export type SummaryCandidate = {
  runDate: string;
  code: string;
  strategy: Strategy;
  conditionId: string | null;
  /** 候補日の終値。無ければ null。 */
  closeAtRun: number | null;
  /** 20 営業日後の終値。まだ無ければ null。 */
  closeAfter20: number | null;
};

export type SummaryCondition = {
  id: string;
  strategy: Strategy;
  version: number;
  params: unknown;
  isActive: boolean;
};

export type MonthlySummaryInput = {
  /** YYYY-MM */
  month: string;
  candidates: SummaryCandidate[];
  /** その月が期日の見通しの判定。未判定は null。 */
  verdicts: (Verdict | null)[];
  hypothesisCounts: Record<HypothesisStatus, number>;
  /** 条件の版（候補の条件の版を引くため、有効でないものも含める）。 */
  conditions: SummaryCondition[];
};

export type GroupStats = {
  strategy: Strategy;
  /** 条件の版。条件が分からない候補は null。 */
  version: number | null;
  count: number;
  stocks: number;
  /** リターンが出せた件数。 */
  evaluated: number;
  avgReturn: number | null;
  winRate: number | null;
};

const DASH = "—";

/** リターン = 20 営業日後の終値 ÷ 候補日の終値 − 1。出せなければ null。 */
export function candidateReturn(c: SummaryCandidate): number | null {
  if (c.closeAtRun === null || c.closeAfter20 === null || c.closeAtRun <= 0) return null;
  return c.closeAfter20 / c.closeAtRun - 1;
}

/** 「+0.0%」の形。0 に丸まるときは符号を + にそろえる。 */
export function formatReturn(v: number | null): string {
  if (v === null) return DASH;
  const s = (v * 100).toFixed(1);
  if (Number(s) === 0) return "+0.0%";
  return `${v > 0 ? "+" : ""}${s}%`;
}

export function formatRate(v: number | null): string {
  return v === null ? DASH : `${Math.round(v * 100)}%`;
}

/** 戦略と条件の版ごとに集計する。戦略は清原流、遠藤流の順、版は小さい順。 */
export function aggregate(
  candidates: SummaryCandidate[],
  conditions: SummaryCondition[],
): GroupStats[] {
  const versionOf = new Map(conditions.map((c) => [c.id, c.version]));
  const groups = new Map<
    string,
    { strategy: Strategy; version: number | null; rows: SummaryCandidate[] }
  >();
  for (const c of candidates) {
    const version = c.conditionId ? (versionOf.get(c.conditionId) ?? null) : null;
    const key = `${c.strategy}:${version ?? ""}`;
    const g = groups.get(key) ?? { strategy: c.strategy, version, rows: [] };
    g.rows.push(c);
    groups.set(key, g);
  }
  const out: GroupStats[] = [];
  for (const g of groups.values()) {
    const returns = g.rows.map(candidateReturn).filter((r): r is number => r !== null);
    out.push({
      strategy: g.strategy,
      version: g.version,
      count: g.rows.length,
      stocks: new Set(g.rows.map((r) => r.code)).size,
      evaluated: returns.length,
      avgReturn: returns.length ? returns.reduce((a, b) => a + b, 0) / returns.length : null,
      winRate: returns.length ? returns.filter((r) => r > 0).length / returns.length : null,
    });
  }
  return out.sort(
    (a, b) =>
      STRATEGIES.indexOf(a.strategy) - STRATEGIES.indexOf(b.strategy) ||
      (a.version ?? Number.MAX_SAFE_INTEGER) - (b.version ?? Number.MAX_SAFE_INTEGER),
  );
}

/** 的中率 = hit ÷ 判定済み（partial は分母にだけ入る）。判定済みが 0 件なら null。 */
export function hitRate(verdicts: (Verdict | null)[]): { judged: number; rate: number | null } {
  const judged = verdicts.filter((v) => v !== null);
  if (judged.length === 0) return { judged: 0, rate: null };
  return { judged: judged.length, rate: judged.filter((v) => v === "hit").length / judged.length };
}

/** claude.ai に貼って改善案を作るための、月の集計と指示文。 */
export function buildMonthlySummary(input: MonthlySummaryInput): string {
  const rows = aggregate(input.candidates, input.conditions);
  const lines: string[] = [
    `## 月次の集計（${input.month}）`,
    "",
    "| 戦略 | 条件の版 | 候補（延べ） | 銘柄数 | 平均リターン（20 営業日後） | 勝率 |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  if (rows.length === 0) lines.push(`| ${DASH} | ${DASH} | 0 | 0 | ${DASH} | ${DASH} |`);
  for (const r of rows) {
    lines.push(
      `| ${STRATEGY_LABEL[r.strategy]} | ${r.version === null ? DASH : `v${r.version}`} | ${r.count} | ${r.stocks} | ${formatReturn(r.avgReturn)} | ${formatRate(r.winRate)} |`,
    );
  }
  const { judged, rate } = hitRate(input.verdicts);
  lines.push(
    "",
    `見通しの的中率: ${formatRate(rate)}（判定済み ${judged} 件）`,
    "",
    "仮説の状態: " +
      (Object.keys(STATUS_LABELS) as HypothesisStatus[])
        .map((s) => `${STATUS_LABELS[s]} ${input.hypothesisCounts[s] ?? 0} 件`)
        .join("、"),
    "",
    "## 有効な条件（params）",
  );
  const active = input.conditions
    .filter((c) => c.isActive)
    .sort((a, b) => STRATEGIES.indexOf(a.strategy) - STRATEGIES.indexOf(b.strategy));
  if (active.length === 0) lines.push("", "有効な条件はありません");
  for (const c of active) {
    lines.push(
      "",
      `### ${STRATEGY_LABEL[c.strategy]} v${c.version}`,
      "```json",
      JSON.stringify(c.params, null, 2),
      "```",
    );
  }
  lines.push("", INSTRUCTION);
  return lines.join("\n");
}

/** 月の初日と末日。 */
export function monthRange(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}` };
}

export function isMonth(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

/** 初期の月。前の月。12 月の間は今の月。 */
export function defaultMonth(now: Date): string {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  if (m === 12) return `${y}-12`;
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, "0")}`;
}
