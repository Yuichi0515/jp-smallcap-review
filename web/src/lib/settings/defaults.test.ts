import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, RULE_TYPES } from "./defaults";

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
