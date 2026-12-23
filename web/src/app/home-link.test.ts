import { describe, expect, it } from "vitest";
import { showHomeLink } from "./home-link";

describe("showHomeLink: すべての画面に「← ホームへ」を出す（ホームとログインを除く）", () => {
  it.each([
    "/candidates",
    "/hypotheses",
    "/hypotheses/abc-123",
    "/hypotheses/new",
    "/stocks/7203",
    "/tuning",
    "/reviews",
    "/proposals",
    "/notifications",
    "/import",
    "/settings",
  ])("%s ではリンクを出す", (path) => {
    expect(showHomeLink(path)).toBe(true);
  });

  it("/（ホーム）では出さない", () => {
    expect(showHomeLink("/")).toBe(false);
  });

  it("/login では出さない", () => {
    expect(showHomeLink("/login")).toBe(false);
    expect(showHomeLink("/login/")).toBe(false);
  });

  it("パスが取れないときは出さない", () => {
    expect(showHomeLink(null)).toBe(false);
  });
});
