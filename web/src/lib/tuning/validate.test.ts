import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS } from "@/lib/screening/rules";
import { NUM_SPECS, parseNumber, validateForm, type RawForm } from "./validate";

const valid: RawForm = {
  "universe.max_market_cap": "5000000000",
  "universe.markets": ["グロース"],
  "universe.min_close": "200",
  "universe.min_avg_turnover_20d": "20000000",
  "universe.min_price_days": "30",
  "kiyohara.min_net_cash_ratio": "0.8",
  "kiyohara.top_n": "5",
  "endo.min_sales_growth": "0.3",
  "endo.min_op_growth": "0.1",
  "endo.top_n": "7",
  "endo.exclude_overheated": "on",
};

describe("parseNumber", () => {
  it("数値でない・空欄・範囲外・整数でないものを弾く", () => {
    expect("error" in parseNumber("abc", { min: 0, max: 10 })).toBe(true);
    expect("error" in parseNumber("  ", { min: 0, max: 10 })).toBe(true);
    expect("error" in parseNumber("Infinity", { min: 0, max: 10 })).toBe(true);
    expect("error" in parseNumber("11", { min: 0, max: 10 })).toBe(true);
    expect("error" in parseNumber("-1", { min: 0, max: 10 })).toBe(true);
    expect("error" in parseNumber("1.5", { min: 0, max: 10, integer: true })).toBe(true);
    expect(parseNumber("10", { min: 0, max: 10 })).toEqual({ value: 10 });
  });

  it("境界の値（下限・上限ちょうど）は通り、わずかに外れると弾く", () => {
    expect(parseNumber("0", { min: 0, max: 10 })).toEqual({ value: 0 });
    expect(parseNumber("10", { min: 0, max: 10 })).toEqual({ value: 10 });
    expect("error" in parseNumber("10.0001", { min: 0, max: 10 })).toBe(true);
    expect("error" in parseNumber("-0.0001", { min: 0, max: 10 })).toBe(true);
  });
});

describe("validateForm", () => {
  it("清原流: 正しい入力は base に重ねた条件セットになり、遠藤流の項目は変わらない", () => {
    const r = validateForm("kiyohara", valid, DEFAULT_PARAMS);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.params.universe.max_market_cap).toBe(5000000000);
    expect(r.params.universe.markets).toEqual(["グロース"]);
    expect(r.params.kiyohara.top_n).toBe(5);
    expect(r.params.kiyohara.weights).toEqual(DEFAULT_PARAMS.kiyohara.weights);
    expect(r.params.endo).toEqual(DEFAULT_PARAMS.endo);
  });

  it("遠藤流: しきい値、過熱の除外、候補数を読む。チェックが無ければ除外しない", () => {
    const r = validateForm("endo", { ...valid, "endo.exclude_overheated": undefined }, DEFAULT_PARAMS);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.params.endo).toMatchObject({
      min_sales_growth: 0.3,
      min_op_growth: 0.1,
      exclude_overheated: false,
      top_n: 7,
    });
    expect(r.params.kiyohara).toEqual(DEFAULT_PARAMS.kiyohara);
  });

  it("範囲外・整数でない・市場なしはエラーに項目名が付く", () => {
    const r = validateForm(
      "kiyohara",
      { ...valid, "kiyohara.top_n": "0", "universe.min_price_days": "1.5", "universe.markets": [] },
      DEFAULT_PARAMS,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual([
      "kiyohara.top_n",
      "universe.markets",
      "universe.min_price_days",
    ]);
  });

  it("欠けた値（キーなし・空欄）は項目ごとのエラーになる", () => {
    const r = validateForm(
      "kiyohara",
      { ...valid, "kiyohara.top_n": undefined, "universe.min_close": "" },
      DEFAULT_PARAMS,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors["kiyohara.top_n"]).toBe("入力してください");
    expect(r.errors["universe.min_close"]).toBe("入力してください");
  });

  it("数値でない値はメッセージ付きのエラーになる", () => {
    const r = validateForm("kiyohara", { ...valid, "universe.max_market_cap": "abc" }, DEFAULT_PARAMS);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors["universe.max_market_cap"]).toBe("数値で入力してください");
  });

  it("境界の値: 候補数 N の下限 1 と上限 100 は通り、0 と 101 は弾く", () => {
    const spec = NUM_SPECS["kiyohara.top_n"];
    for (const n of [spec.min, spec.max]) {
      const r = validateForm("kiyohara", { ...valid, "kiyohara.top_n": String(n) }, DEFAULT_PARAMS);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.params.kiyohara.top_n).toBe(n);
    }
    for (const n of [spec.min - 1, spec.max + 1]) {
      const r = validateForm("kiyohara", { ...valid, "kiyohara.top_n": String(n) }, DEFAULT_PARAMS);
      expect(r.ok).toBe(false);
    }
  });

  it("選んだ戦略でない区分の入力は見ない", () => {
    const r = validateForm("kiyohara", { ...valid, "endo.top_n": "abc" }, DEFAULT_PARAMS);
    expect(r.ok).toBe(true);
  });
});
