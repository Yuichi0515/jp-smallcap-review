import { describe, expect, it } from "vitest";
import { computeChartGeometry } from "./chart";

const p = (close: number, i = 0) => ({ date: `2026-01-${String(i + 1).padStart(2, "0")}`, close });

describe("computeChartGeometry", () => {
  it("点が無ければ null", () => {
    expect(computeChartGeometry([], 100, 50)).toBeNull();
  });

  it("最小は下端、最大は上端、x は等間隔（余白あり）", () => {
    const g = computeChartGeometry([p(100, 0), p(200, 1), p(150, 2)], 108, 58, 8)!;
    expect(g.points).toBe("8,50 54,8 100,29");
    expect(g.min).toBe(100);
    expect(g.max).toBe(200);
    expect(g.count).toBe(3);
  });

  it("点が 1 つなら中央に置く", () => {
    expect(computeChartGeometry([p(100)], 100, 50)!.points).toBe("50,25");
  });

  it("全部同じ値なら縦の中央の水平線", () => {
    expect(computeChartGeometry([p(5, 0), p(5, 1)], 100, 50, 0)!.points).toBe("0,25 100,25");
  });
});
