import { describe, expect, it } from "vitest";
import { isCurrent, MAIN_NAV, OTHER_NAV, showHeader } from "./nav";

const ALL = [...MAIN_NAV, ...OTHER_NAV];
const current = (path: string) => ALL.filter((n) => isCurrent(n.href, path)).map((n) => n.label);

describe("showHeader: ログイン以外のすべての画面にメニューを出す", () => {
  it.each(["/", "/candidates", "/hypotheses/abc-123", "/stocks/7203", "/notifications", "/import"])(
    "%s では出す",
    (path) => expect(showHeader(path)).toBe(true),
  );

  it("/login では出さない", () => {
    expect(showHeader("/login")).toBe(false);
    expect(showHeader("/login/")).toBe(false);
  });

  it("パスが取れないときは出さない", () => {
    expect(showHeader(null)).toBe(false);
  });
});

describe("isCurrent: 今の画面の項目だけに印を付ける", () => {
  it.each([
    ["/", ["ホーム"]],
    ["/candidates", ["候補"]],
    ["/stocks/7203", ["候補"]],
    ["/hypotheses/new", ["仮説"]],
    ["/tuning/merged", ["チューニング"]],
    ["/notifications", []],
    ["/hypotheses-old", []],
  ])("%s → %j", (path, labels) => expect(current(path)).toEqual(labels));
});
