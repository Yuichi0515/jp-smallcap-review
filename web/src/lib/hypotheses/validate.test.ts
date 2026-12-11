import { describe, expect, it } from "vitest";
import { BODY_MAX_LENGTH, validateHypothesisInput } from "./validate";

describe("validateHypothesisInput", () => {
  it("前後の空白を取り除いて受け付ける", () => {
    expect(validateHypothesisInput({ code: " 1111 ", body: "  割安 \n" })).toEqual({
      ok: true,
      value: { code: "1111", body: "割安" },
    });
  });

  it("銘柄コードが空・文字列でないときは拒否する", () => {
    expect(validateHypothesisInput({ code: "", body: "x" }).ok).toBe(false);
    expect(validateHypothesisInput({ code: null, body: "x" }).ok).toBe(false);
  });

  it("本文が空（空白のみ含む）なら拒否する", () => {
    expect(validateHypothesisInput({ code: "1111", body: "  \n " }).ok).toBe(false);
    expect(validateHypothesisInput({ code: "1111" }).ok).toBe(false);
  });

  it("本文が上限ちょうどなら受け付け、超えたら拒否する", () => {
    const at = validateHypothesisInput({ code: "1111", body: "あ".repeat(BODY_MAX_LENGTH) });
    const over = validateHypothesisInput({ code: "1111", body: "あ".repeat(BODY_MAX_LENGTH + 1) });
    expect(at.ok).toBe(true);
    expect(over.ok).toBe(false);
  });
});
