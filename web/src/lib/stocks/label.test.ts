import { describe, expect, it } from "vitest";
import { stockLabel } from "./label";

describe("stockLabel", () => {
  it("会社名「テスト工業」とコード 1111 を渡すと「テスト工業」を返す", () => {
    expect(stockLabel("テスト工業", "1111")).toBe("テスト工業");
  });

  it("全角の英数字は半角にする", () => {
    expect(stockLabel("Ａｂｃ", "1111")).toBe("Abc");
  });

  it.each([null, undefined, "", "  "])("会社名が無い（%j）ときはコード「1111」を返す", (name) => {
    expect(stockLabel(name, "1111")).toBe("1111");
  });
});
