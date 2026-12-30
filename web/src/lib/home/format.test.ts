import { describe, expect, it } from "vitest";
import { formatPrice, formatProfit, formatQty } from "./format";

describe("ホームの保有の表示", () => {
  it("株価と株数は 3 桁区切りにし、無ければ「-」", () => {
    expect(formatPrice(1234.5)).toBe("1,234.5円");
    expect(formatPrice(null)).toBe("-");
    expect(formatQty(1200)).toBe("1,200株");
    expect(formatQty(null)).toBe("-");
  });

  it("損益は符号つきの円と率で出す", () => {
    expect(formatProfit(6000, 0.15)).toBe("+6,000円（+15.0%）");
    expect(formatProfit(-8400, -0.21)).toBe("-8,400円（-21.0%）");
    expect(formatProfit(0, 0)).toBe("0円（0.0%）");
    expect(formatProfit(-0.2, -0.0001)).toBe("0円（0.0%）");
    expect(formatProfit(null, null)).toBe("-");
  });
});
