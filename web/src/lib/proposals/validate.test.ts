import { describe, expect, it } from "vitest";
import { validateDecisionInput, validateProposalInput } from "./validate";

describe("validateProposalInput", () => {
  it("月が YYYY-MM、対象が screening か analysis、本文 1〜20,000 文字なら通る", () => {
    const r = validateProposalInput({ periodMonth: "2026-12", target: "analysis", body: " 案 " });
    expect(r).toEqual({ ok: true, value: { periodMonth: "2026-12", target: "analysis", body: "案" } });
    expect(
      validateProposalInput({ periodMonth: "2026-01", target: "screening", body: "a".repeat(20000) }).ok,
    ).toBe(true);
  });
  it("月の形が違えばエラー", () => {
    for (const m of ["2026-13", "2026-1", "2026-12-01", "", 5]) {
      expect(validateProposalInput({ periodMonth: m, target: "screening", body: "x" }).ok).toBe(false);
    }
  });
  it("対象が違えばエラー", () => {
    expect(validateProposalInput({ periodMonth: "2026-12", target: "other", body: "x" })).toEqual({
      ok: false,
      error: "対象を選んでください",
    });
  });
  it("本文が空、または 20,001 文字ならエラー", () => {
    expect(validateProposalInput({ periodMonth: "2026-12", target: "screening", body: "  " }).ok).toBe(false);
    expect(
      validateProposalInput({ periodMonth: "2026-12", target: "screening", body: "a".repeat(20001) }).ok,
    ).toBe(false);
  });
});

describe("validateDecisionInput", () => {
  it("採用か見送りと 1〜2,000 文字の理由なら通る", () => {
    expect(validateDecisionInput({ id: "p1", decision: "rejected", note: " 理由 " })).toEqual({
      ok: true,
      value: { id: "p1", decision: "rejected", note: "理由" },
    });
    expect(validateDecisionInput({ id: "p1", decision: "adopted", note: "a".repeat(2000) }).ok).toBe(true);
  });
  it("決定が違う、理由が空、2,001 文字ならエラー", () => {
    expect(validateDecisionInput({ id: "p1", decision: "proposed", note: "x" }).ok).toBe(false);
    expect(validateDecisionInput({ id: "p1", decision: "adopted", note: " " }).ok).toBe(false);
    expect(validateDecisionInput({ id: "p1", decision: "adopted", note: "a".repeat(2001) }).ok).toBe(false);
    expect(validateDecisionInput({ id: "", decision: "adopted", note: "x" }).ok).toBe(false);
  });
});
