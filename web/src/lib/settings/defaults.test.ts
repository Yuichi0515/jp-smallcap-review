import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CATALYST_RULE_TYPES, DEFAULT_RULES, RULE_LABELS, RULE_TYPES } from "./defaults";

const path = fileURLToPath(
  new URL("../../../../batch/tests/expected/m4_notifications.json", import.meta.url),
);
const expected = JSON.parse(readFileSync(path, "utf-8")) as {
  default_rules: Record<string, { enabled: boolean; priority: string } & Record<string, unknown>>;
};

describe("DEFAULT_RULES", () => {
  it("初期値は m4_notifications.json の default_rules と一致する", () => {
    const actual = Object.fromEntries(
      RULE_TYPES.map((t) => [
        t,
        { enabled: DEFAULT_RULES[t].enabled, priority: DEFAULT_RULES[t].priority, ...DEFAULT_RULES[t].params },
      ]),
    );
    expect(actual).toEqual(expected.default_rules);
  });
});

describe("カタリストの通知設定", () => {
  it("設定が無いとき、画面ではオン、優先度は高 / 中で表示される（しきい値は無い）", () => {
    expect(DEFAULT_RULES.catalyst_activist).toEqual({ enabled: true, priority: "high", params: {} });
    expect(DEFAULT_RULES.catalyst_kiyohara_realistic).toEqual({ enabled: true, priority: "mid", params: {} });
  });
  it("設定画面に出る表示名", () => {
    expect(RULE_LABELS.catalyst_activist).toBe("アクティビストの大量保有");
    expect(RULE_LABELS.catalyst_kiyohara_realistic).toBe("清原流（現実的）の判定変化");
    expect(RULE_LABELS.catalyst_tob).toBe("TOB・MBO");
    expect(DEFAULT_RULES.catalyst_tob).toEqual({ enabled: true, priority: "high", params: {} });
  });
  it("フェーズ2の 3 種類の表示名と初期値（増配・決算発表予定・仮説の破棄条件）", () => {
    expect(RULE_LABELS.catalyst_dividend).toBe("増配");
    expect(DEFAULT_RULES.catalyst_dividend).toEqual({ enabled: true, priority: "high", params: {} });
    expect(RULE_LABELS.earnings_date).toBe("決算発表予定");
    expect(DEFAULT_RULES.earnings_date).toEqual({ enabled: true, priority: "mid", params: {} });
    expect(RULE_LABELS.hypothesis_break).toBe("仮説の破棄条件");
    expect(DEFAULT_RULES.hypothesis_break).toEqual({ enabled: true, priority: "high", params: {} });
  });
  it("決算後の仮説の検証の表示名と初期値（オン・優先度 mid）", () => {
    expect(RULE_LABELS.hypothesis_check).toBe("決算後の仮説の検証");
    expect(DEFAULT_RULES.hypothesis_check).toEqual({ enabled: true, priority: "mid", params: {} });
    expect(RULE_TYPES as readonly string[]).not.toContain("hypothesis_check");
  });
  it("過去検証の完了の表示名と初期値（オン・優先度 low）", () => {
    expect(RULE_LABELS.backtest_done).toBe("過去検証の完了");
    expect(DEFAULT_RULES.backtest_done).toEqual({ enabled: true, priority: "low", params: {} });
    expect(RULE_TYPES as readonly string[]).not.toContain("backtest_done");
  });
  it("適時開示の 2 種類の表示名と初期値（オン・優先度 mid）", () => {
    expect(RULE_LABELS.disclosure_earnings).toBe("決算数値の更新");
    expect(DEFAULT_RULES.disclosure_earnings).toEqual({ enabled: true, priority: "mid", params: {} });
    expect(RULE_LABELS.disclosure_large_holding).toBe("大量保有報告（アクティビスト以外）");
    expect(DEFAULT_RULES.disclosure_large_holding).toEqual({ enabled: true, priority: "mid", params: {} });
    for (const t of ["disclosure_earnings", "disclosure_large_holding"]) {
      expect(RULE_TYPES as readonly string[]).not.toContain(t);
    }
  });
  it("catalyst_dividend は CATALYST_RULE_TYPES に入り、m4 の対象（RULE_TYPES）には 3 種類とも入らない", () => {
    expect(CATALYST_RULE_TYPES).toContain("catalyst_dividend");
    for (const t of ["catalyst_dividend", "earnings_date", "hypothesis_break"]) {
      expect(RULE_TYPES as readonly string[]).not.toContain(t);
    }
  });
});
