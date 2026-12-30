import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { excerpt, groupByStatus, loadHypotheses } from "./load";

function fakeSupabase(result: { data: unknown; error: unknown }) {
  const ops: [string, unknown[]][] = [];
  const tables: string[] = [];
  const client = {
    from(table: string) {
      tables.push(table);
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "order"]) {
        q[op] = (...args: unknown[]) => {
          ops.push([op, args]);
          return q;
        };
      }
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, ops, tables };
}

describe("excerpt", () => {
  it("短い本文はそのまま、改行は空白にする", () => {
    expect(excerpt("a\n b")).toBe("a b");
  });
  it("長い本文は先頭だけにして省略記号をつける", () => {
    expect(excerpt("あ".repeat(10), 5)).toBe("あああああ…");
    expect(excerpt("あ".repeat(5), 5)).toBe("あああああ");
  });
});

describe("loadHypotheses", () => {
  it("hypotheses を新しい順に読み、銘柄名・本文の先頭・作成日に整える", async () => {
    const { client, ops, tables } = fakeSupabase({
      data: [
        {
          id: "h1",
          code: "1111",
          body: "割安で成長している",
          status: "open",
          created_at: "2026-12-10T03:00:00+00:00",
          stocks: { name: "A社" },
          hypothesis_checks: [
            { disclosed_date: "2026-08-10", verdict: "on_track", reasons: [] },
            { disclosed_date: "2026-11-10", verdict: "warning", reasons: ["営業減益 -5.0%", 1] },
          ],
        },
        {
          id: "h2",
          code: "2222",
          body: "x",
          status: "confirmed",
          created_at: "2026-12-01T00:00:00+00:00",
          stocks: [{ name: "B社" }],
        },
        {
          id: "h3",
          code: "3333",
          body: "y",
          status: "unknown",
          created_at: "2026-11-01T00:00:00+00:00",
          stocks: null,
        },
      ],
      error: null,
    });
    const rows = await loadHypotheses(client);
    expect(tables).toEqual(["hypotheses"]);
    expect(ops).toContainEqual(["order", ["created_at", { ascending: false }]]);
    expect(rows).toEqual([
      {
        id: "h1",
        code: "1111",
        name: "A社",
        excerpt: "割安で成長している",
        status: "open",
        createdDate: "2026-12-10",
        check: { verdict: "warning", reasons: ["営業減益 -5.0%"] },
      },
      {
        id: "h2",
        code: "2222",
        name: "B社",
        excerpt: "x",
        status: "confirmed",
        createdDate: "2026-12-01",
        check: null,
      },
    ]);
  });

  it("読み込みに失敗したら例外にする", async () => {
    const { client } = fakeSupabase({ data: null, error: { message: "boom" } });
    await expect(loadHypotheses(client)).rejects.toThrow("boom");
  });
});

describe("groupByStatus", () => {
  it("状態ごとに分け、順序を保つ", () => {
    const mk = (id: string, status: "open" | "closed") => ({
      id,
      code: "1",
      name: null,
      excerpt: "",
      status,
      createdDate: "2026-01-01",
      check: null,
    });
    const g = groupByStatus([mk("a", "open"), mk("b", "closed"), mk("c", "open")]);
    expect(g.open.map((r) => r.id)).toEqual(["a", "c"]);
    expect(g.closed.map((r) => r.id)).toEqual(["b"]);
    expect(g.confirmed).toEqual([]);
  });
});
