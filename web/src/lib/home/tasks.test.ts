import { describe, expect, it } from "vitest";
import { rulerPositions, sparkline } from "./figure";
import { buildHoldingRows } from "./load";
import { buildTasks, sortByUrgency } from "./tasks";

const row = (code: string, close: number, target: number | null = null, hypothesis_id?: string) =>
  buildHoldingRows(
    [{ code, amount: 1000 }],
    [{ code, entry_price: 1000, stop_loss_pct: 20, target_price: target, hypothesis_id, hypotheses: { body: "本文" } }],
    [{ code, close }],
  )[0];

describe("buildTasks", () => {
  it("損切り割れ、接近、目標到達、分析、通知の順に並べる", () => {
    const holdings = [row("1", 1100), row("2", 1300, 1200), row("3", 820, null, "h3"), row("4", 700)];
    const target = { code: "9", name: "A社", picks: [], streak: 3 };
    const tasks = buildTasks(holdings, [target], 2);
    expect(tasks.map((t) => t.title)).toEqual([
      "4を売るか決める",
      "3を売るか決める",
      "2を売るか決める",
      "候補の 1 社を分析する",
      "通知を 2 件読む",
    ]);
    expect(tasks.map((t) => t.urgent)).toEqual([true, true, false, false, false]);
    expect(tasks.map((t) => t.detail).slice(0, 3)).toEqual([
      "損切りラインを割っています",
      "損切りまで 2.4%",
      "目標の 1,200円に届きました",
    ]);
    expect(tasks[0].href).toBe("/stocks/4");
    expect(tasks[1].href).toBe("/hypotheses/h3");
    expect(tasks[3].href).toBe("/stocks/9#analysis");
    expect(sortByUrgency(holdings).map((h) => h.code)).toEqual(["4", "3", "2", "1"]);
  });

  it("何も無ければ空にする", () => {
    expect(buildTasks([row("1", 1100)], [], 0)).toEqual([]);
  });
});

describe("rulerPositions", () => {
  it("損切りを 0、目標を 100 とした位置を出す", () => {
    expect(rulerPositions({ stop: 800, entry: 1000, close: 1100, target: 1200 })).toEqual({ entry: 50, close: 75 });
  });

  it("範囲の外は端に寄せる", () => {
    expect(rulerPositions({ stop: 800, entry: 1000, close: 700, target: 1200 })?.close).toBe(0);
    expect(rulerPositions({ stop: 800, entry: 1000, close: 1500, target: 1200 })?.close).toBe(100);
  });

  it("目標が無ければ、高い方の値が右端の手前に来る", () => {
    expect(rulerPositions({ stop: 800, entry: 1000, close: 1100, target: null })?.close).toBe(90.9);
  });

  it("目標が損切り以下なら null", () => {
    expect(rulerPositions({ stop: 800, entry: 1000, close: 900, target: 800 })).toBeNull();
  });
});

describe("sparkline", () => {
  it("高い値ほど上に置き、購入株価の高さも返す", () => {
    expect(sparkline([100, 200], 150)).toEqual({ points: "0,94 100,6", entryY: 50 });
  });

  it("点が足りなければ null、値が同じなら中央", () => {
    expect(sparkline([100], 100)).toBeNull();
    expect(sparkline([5, 5], null)).toEqual({ points: "0,50 100,50", entryY: null });
  });
});
