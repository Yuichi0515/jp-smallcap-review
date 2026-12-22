import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS } from "@/lib/screening/rules";
import type { ConditionVersion } from "./data";
import { findVersion, formatDateTime, parseVersion, pickVersion } from "./format";

const v = (version: number): ConditionVersion => ({
  id: `id${version}`,
  version,
  params: DEFAULT_PARAMS,
  isActive: false,
  note: null,
  createdAt: "2026-01-01T00:00:00Z",
});

describe("formatDateTime", () => {
  it("作成日時を日本時間で表示する", () => {
    expect(formatDateTime("2026-03-01T20:30:00Z")).toBe("2026-03-02 05:30");
  });
  it.each([null, undefined, "", "abc"])("%s は - にする", (x) => {
    expect(formatDateTime(x)).toBe("-");
  });
});

describe("parseVersion", () => {
  it("選んだ版は URL の version から読む", () => {
    expect(parseVersion("3")).toBe(3);
  });
  it.each([undefined, "", "0", "-1", "1.5", "abc", "01", ["1", "2"]])("%s は null", (x) => {
    expect(parseVersion(x)).toBeNull();
  });
});

describe("findVersion", () => {
  it("該当の版を返し、無ければ null", () => {
    const list = [v(2), v(1)];
    expect(findVersion(list, 1)?.id).toBe("id1");
    expect(findVersion(list, 9)).toBeNull();
    expect(findVersion(list, null)).toBeNull();
  });
});

describe("pickVersion", () => {
  const act = (n: number): ConditionVersion => ({ ...v(n), isActive: true });
  it("URL に version が無いときは有効な版を選ぶ", () => {
    expect(pickVersion([v(3), act(2), v(1)], null)?.version).toBe(2);
  });
  it("有効な版が無ければ最新の版を選ぶ", () => {
    expect(pickVersion([v(3), v(2), v(1)], null)?.version).toBe(3);
  });
  it("版が 1 つも無ければ null", () => {
    expect(pickVersion([], null)).toBeNull();
  });
  it("version の指定があればその版を選ぶ", () => {
    expect(pickVersion([v(3), act(2), v(1)], 1)?.version).toBe(1);
  });
  it("指定された版が無ければ null（有効な版に置き換えない）", () => {
    expect(pickVersion([v(3), act(2)], 9)).toBeNull();
  });
});
