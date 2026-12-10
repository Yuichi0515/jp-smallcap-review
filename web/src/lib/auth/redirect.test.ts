import { describe, expect, it } from "vitest";
import { decideRedirect, safeNextPath } from "./redirect";

describe("decideRedirect", () => {
  it("未ログインで保護されたページを開くと、元のパスを付けて /login に送る", () => {
    expect(decideRedirect("/candidates", "?strategy=endo", false)).toBe(
      "/login?next=%2Fcandidates%3Fstrategy%3Dendo",
    );
  });

  it("未ログインで /login を開いても転送しない", () => {
    expect(decideRedirect("/login", "", false)).toBeNull();
  });

  it("ログイン済みで保護されたページを開いても転送しない", () => {
    expect(decideRedirect("/", "", true)).toBeNull();
  });

  it("ログイン済みで /login を開くと next に戻す", () => {
    expect(decideRedirect("/login", "?next=%2Fcandidates", true)).toBe("/candidates");
  });

  it("/loginx のような似た名前のページは保護する", () => {
    expect(decideRedirect("/loginx", "", false)).toBe("/login?next=%2Floginx");
  });
});

describe("safeNextPath", () => {
  it.each([
    [null, "/"],
    ["", "/"],
    ["https://evil.example.com", "/"],
    ["//evil.example.com", "/"],
    ["/\\evil.example.com", "/"],
    ["/plans/1", "/plans/1"],
    ["/\t/evil.example.com", "/"],
    ["/\n/evil.example.com", "/"],
    ["/plans/\r1", "/"],
  ])("%s → %s（サイト内のパスだけを許す）", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});
