import { describe, expect, it } from "vitest";
import { STATUS_LABEL, TARGET_LABEL } from "./labels";

describe("改善提案の表示名", () => {
  it("状態は「検討中」「採用」「見送り」で表示する（受け入れ条件）", () => {
    expect(STATUS_LABEL).toEqual({ proposed: "検討中", adopted: "採用", rejected: "見送り" });
  });

  it("対象は「条件」「分析テンプレート」で表示する（受け入れ条件）", () => {
    expect(TARGET_LABEL).toEqual({ screening: "条件", analysis: "分析テンプレート" });
  });
});
