import { describe, expect, it } from "vitest";
import { stockLabel } from "./label";

describe("stockLabel", () => {
  it("会社名「テスト工業」とコード 1111 を渡すと「テスト工業」を返す", () => {
    expect(stockLabel("テスト工業", "1111")).toBe("テスト工業");
  });

  it("会社名が null か空文字なら「1111」を返す", () => {
    expect(stockLabel(null, "1111")).toBe("1111");
    expect(stockLabel("", "1111")).toBe("1111");
    expect(stockLabel(undefined, "1111")).toBe("1111");
  });
});
