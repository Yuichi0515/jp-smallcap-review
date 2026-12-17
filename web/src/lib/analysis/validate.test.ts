import { describe, expect, it } from "vitest";
import { extractSources, guessVerdict, REPORT_MAX_LENGTH, validateReportInput } from "./validate";

const base = {
  code: "13010",
  framework: "kiyohara",
  verdict: "watch",
  body: "本文",
};

describe("validateReportInput", () => {
  it("正しい入力を整える（仮説なしは null）", () => {
    const r = validateReportInput({
      ...base,
      body: "  本文  ",
      hypothesisId: "",
    });
    expect(r).toEqual({
      ok: true,
      value: {
        code: "13010",
        framework: "kiyohara",
        verdict: "watch",
        body: "本文",
        hypothesisId: null,
        sources: [],
      },
    });
  });
  it("仮説の id を受け取る", () => {
    const id = "11111111-2222-3333-4444-555555555555";
    const r = validateReportInput({ ...base, hypothesisId: id });
    expect(r.ok && r.value.hypothesisId).toBe(id);
  });
  it.each([
    [{ ...base, code: "" }, "銘柄が見つかりません"],
    [{ ...base, framework: "other" }, "分析の視点"],
    [{ ...base, verdict: "sell" }, "結論を選んでください"],
    [{ ...base, verdict: null }, "結論を選んでください"],
    [{ ...base, body: "   " }, "レポートを貼り付けてください"],
    [{ ...base, body: "a".repeat(REPORT_MAX_LENGTH + 1) }, "文字までです"],
    [{ ...base, hypothesisId: "abc" }, "ひも付ける仮説が見つかりません"],
  ])("不正な入力はエラー %#", (input, msg) => {
    const r = validateReportInput(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(msg);
  });
});

describe("extractSources", () => {
  it("URL を順に重複なく拾い、文末の句読点や閉じかっこを除く", () => {
    const body =
      "参照: https://example.com/a。（https://example.com/b）\n- https://example.com/a\n[x](https://example.com/c)";
    expect(extractSources(body)).toEqual([
      "https://example.com/a",
      "https://example.com/b",
      "https://example.com/c",
    ]);
  });
  it("http(s) 以外は拾わない", () => {
    expect(extractSources("javascript:alert(1) ftp://x.example")).toEqual([]);
  });
  it("最大 50 件", () => {
    const body = Array.from({ length: 60 }, (_, i) => `https://e.example/${i}`).join(" ");
    expect(extractSources(body)).toHaveLength(50);
  });
});

describe("guessVerdict", () => {
  it("本文の結論の言葉から推測する", () => {
    expect(guessVerdict("最終結論: 今すぐ買う")).toBe("buy_now");
    expect(guessVerdict("結論はカタリストが出るまで監視")).toBe("watch");
    expect(guessVerdict("手出し無用。今すぐ買うべきではない")).toBe("avoid");
    expect(guessVerdict("結論なし")).toBeNull();
  });
});
