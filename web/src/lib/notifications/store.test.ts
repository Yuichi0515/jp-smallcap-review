import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  countUnread,
  loadNotifications,
  loadUnreadCount,
  markAllRead,
  markRead,
  priorityLabel,
} from "./store";

function fake(result: { data?: unknown; count?: number | null; error: unknown }) {
  const calls: [string, unknown[]][] = [];
  const client = {
    from(table: string) {
      calls.push(["from", [table]]);
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "order", "limit", "update", "eq", "is"]) {
        q[op] = (...args: unknown[]) => {
          calls.push([op, args]);
          return q;
        };
      }
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const raw = (id: string, read_at: string | null) => ({
  id,
  title: `t${id}`,
  body: "b",
  code: null,
  priority: "high",
  notify_date: "2026-12-13",
  created_at: "2026-12-13T00:00:00Z",
  read_at,
});

describe("countUnread", () => {
  it("未読 2 件・既読 1 件のとき未読の数が 2 になる", () => {
    const rows = [{ readAt: null }, { readAt: null }, { readAt: "2026-12-13T01:00:00Z" }];
    expect(countUnread(rows)).toBe(2);
  });
});

describe("loadNotifications", () => {
  it("created_at の新しい順に最大 100 件読んで整える", async () => {
    const { client, calls } = fake({ data: [raw("1", null)], error: null });
    const rows = await loadNotifications(client);
    expect(calls).toContainEqual(["order", ["created_at", { ascending: false }]]);
    expect(calls).toContainEqual(["limit", [100]]);
    expect(rows[0]).toMatchObject({ id: "1", notifyDate: "2026-12-13", readAt: null, code: null });
  });
  it("読めなければ例外", async () => {
    const { client } = fake({ data: null, error: { message: "x" } });
    await expect(loadNotifications(client)).rejects.toThrow("通知を読めませんでした");
  });
});

describe("loadUnreadCount", () => {
  it("read_at が null の件数を返す。読めなければ 0", async () => {
    const ok = fake({ count: 3, error: null });
    expect(await loadUnreadCount(ok.client)).toBe(3);
    expect(ok.calls).toContainEqual(["is", ["read_at", null]]);
    expect(await loadUnreadCount(fake({ count: null, error: { message: "x" } }).client)).toBe(0);
  });
});

describe("markRead", () => {
  it("その行の read_at を現在時刻にする", async () => {
    const { client, calls } = fake({ data: [{ id: "1" }], error: null });
    const now = new Date("2026-12-13T09:00:00Z");
    expect(await markRead(client, "1", now)).toEqual({ ok: true });
    expect(calls).toContainEqual(["update", [{ read_at: "2026-12-13T09:00:00.000Z" }]]);
    expect(calls).toContainEqual(["eq", ["id", "1"]]);
  });
  it("id が無い、対象が無いときはエラー", async () => {
    expect((await markRead(fake({ error: null }).client, "")).ok).toBe(false);
    expect((await markRead(fake({ data: [], error: null }).client, "1")).ok).toBe(false);
  });
});

describe("markAllRead", () => {
  it("すべて既読にすると、未読の行だけを更新する問い合わせになる", async () => {
    const { client, calls } = fake({ error: null });
    const now = new Date("2026-12-13T09:00:00Z");
    expect(await markAllRead(client, now)).toEqual({ ok: true });
    expect(calls).toContainEqual(["update", [{ read_at: "2026-12-13T09:00:00.000Z" }]]);
    expect(calls).toContainEqual(["is", ["read_at", null]]);
  });
  it("DB のエラーは汎用の文言にする", async () => {
    const r = await markAllRead(fake({ error: { message: "secret" } }).client);
    expect(r).toEqual({ ok: false, error: expect.not.stringContaining("secret") });
  });
});

describe("priorityLabel", () => {
  it("高・中・低にする", () => {
    expect(priorityLabel("high")).toBe("高");
    expect(priorityLabel("mid")).toBe("中");
    expect(priorityLabel("low")).toBe("低");
    expect(priorityLabel(null)).toBe("-");
  });
});
