import { describe, expect, it } from "vitest";
import type { BacktestResults } from "./load";
import { buildResultRows, hasPending, statusLabel } from "./view";

const hz = {
  count: 12,
  avg_return: 0.021,
  win_rate: 0.58,
  avg_excess: -0.004,
  avg_max_drawdown: -0.05,
  worst_max_drawdown: -0.2,
};

describe("過去検証の表示の組み立て", () => {
  it("状態を「待ち」「実行中」「完了」「失敗」で表示する", () => {
    expect(statusLabel("requested")).toBe("待ち");
    expect(statusLabel("running")).toBe("実行中");
    expect(statusLabel("done")).toBe("完了");
    expect(statusLabel("failed")).toBe("失敗");
  });

  it("待ちか実行中の行があるときだけ pending になる", () => {
    expect(hasPending([{ status: "done" }, { status: "failed" }])).toBe(false);
    expect(hasPending([{ status: "done" }, { status: "requested" }])).toBe(true);
    expect(hasPending([{ status: "running" }])).toBe(true);
    expect(hasPending([])).toBe(false);
  });

  it("結果を調整用・確認用の 5・10・20 日の 6 行にし、値を整える", () => {
    const results: BacktestResults = {
      train: { horizons: { "5": hz, "10": hz, "20": hz } },
      test: { horizons: { "5": hz, "10": hz, "20": hz } },
    };
    const rows = buildResultRows(results);
    expect(rows.map((r) => `${r.period}${r.horizon}`)).toEqual([
      "調整用5 日",
      "調整用10 日",
      "調整用20 日",
      "確認用5 日",
      "確認用10 日",
      "確認用20 日",
    ]);
    expect(rows[0]).toMatchObject({
      count: "12",
      avgReturn: "+2.1%",
      winRate: "58%",
      avgExcess: "-0.4%",
      avgMaxDrawdown: "-5.0%",
      worstMaxDrawdown: "-20.0%",
    });
  });

  it("無い日数や null の値は「—」にする", () => {
    const results = {
      train: { horizons: { "5": { ...hz, avg_return: null } } },
      test: { horizons: {} },
    } as BacktestResults;
    const rows = buildResultRows(results);
    expect(rows[0].avgReturn).toBe("—");
    expect(rows[1].count).toBe("—");
    expect(rows[3].winRate).toBe("—");
  });

  it("小型株平均との差（avg_excess_universe）を整え、値が無い古い結果では「—」にする", () => {
    const results: BacktestResults = {
      train: { horizons: { "5": { ...hz, avg_excess_universe: 0.012 }, "10": hz } },
      test: { horizons: {} },
    };
    const rows = buildResultRows(results);
    expect(rows[0].avgExcessUniverse).toBe("+1.2%");
    expect(rows[1].avgExcessUniverse).toBe("—");
    expect(rows[2].avgExcessUniverse).toBe("—");
  });

  it("結果が無ければ行は空", () => {
    expect(buildResultRows(null)).toEqual([]);
  });
});
