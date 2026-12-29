import { describe, expect, it } from "vitest";
import {
  extractSources,
  FRAMEWORK_LABELS,
  FRAMEWORKS,
  guessVerdict,
  parseVerdictJson,
  REPORT_MAX_LENGTH,
  validateReportInput,
} from "./validate";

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

const fence = (obj: string) => "```json\n" + obj + "\n```";
const OK = (v: string) => fence(JSON.stringify({ format: "jpsc-analysis-v1", verdict: v }));

describe("視点に合流を足す", () => {
  it("清原流、遠藤流、合流の順に選べ、「合流」と表示される", () => {
    expect([...FRAMEWORKS]).toEqual(["kiyohara", "endo", "merged"]);
    expect(FRAMEWORK_LABELS.merged).toBe("合流");
  });

  it("merged の入力を受け付ける", () => {
    expect(validateReportInput({ ...base, framework: "merged" }).ok).toBe(true);
  });
});

describe("parseVerdictJson", () => {
  it("format と verdict が正しければ verdict を返す", () => {
    expect(parseVerdictJson("本文\n" + OK("watch"))).toBe("watch");
  });

  it("JSON が無い・壊れている・別の形式・verdict が不正なら null を返し、例外を投げない", () => {
    expect(parseVerdictJson("本文のみ")).toBeNull();
    expect(parseVerdictJson(fence("{壊れている"))).toBeNull();
    expect(parseVerdictJson(fence(JSON.stringify({ format: "other", verdict: "watch" })))).toBeNull();
    expect(
      parseVerdictJson(fence(JSON.stringify({ format: "jpsc-analysis-v1", verdict: "hold" }))),
    ).toBeNull();
    expect(parseVerdictJson(fence("null"))).toBeNull();
    expect(parseVerdictJson(fence("[1]"))).toBeNull();
  });

  it("JSON が複数あるとき、最後のものを使う", () => {
    expect(parseVerdictJson(OK("avoid") + "\n途中\n" + OK("buy_now"))).toBe("buy_now");
  });
});

describe("guessVerdict と JSON", () => {
  it("JSON が読めたらその verdict を返す", () => {
    expect(guessVerdict("カタリストが出るまで監視\n" + OK("avoid"))).toBe("avoid");
  });

  it("本文に「手出し無用」があっても、JSON が buy_now なら「今すぐ買う」になる", () => {
    expect(guessVerdict("他の銘柄は手出し無用。\n" + OK("buy_now"))).toBe("buy_now");
  });

  it("JSON が読めないときは本文の言葉から推測する", () => {
    expect(guessVerdict("手出し無用\n" + fence("{壊れている"))).toBe("avoid");
  });
});
