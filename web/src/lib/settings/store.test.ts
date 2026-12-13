import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { DEFAULT_RULES } from "./defaults";
import { loadRules, saveRules } from "./store";

describe("loadRules", () => {
  it("行が無い種類は初期値で表示し、保存済みの種類は保存した値を使う", async () => {
    const client = {
      from: () => ({
        select: async () => ({
          data: [{ type: "stop_loss", enabled: false, priority: "low", params: { near_stop_pct: 0.07 } }],
          error: null,
        }),
      }),
    } as unknown as SupabaseClient;
    const r = await loadRules(client);
    expect(r.stop_loss).toEqual({ enabled: false, priority: "low", params: { near_stop_pct: 0.07 } });
    expect(r.volume_surge).toEqual(DEFAULT_RULES.volume_surge);
  });
});

describe("saveRules", () => {
  it("6 種類すべてを (user_id, type) で upsert し、updated_at を入れる", async () => {
    let args: unknown[] = [];
    const client = {
      from: (t: string) => {
        expect(t).toBe("notification_rules");
        return {
          upsert: async (...a: unknown[]) => {
            args = a;
            return { error: null };
          },
        };
      },
    } as unknown as SupabaseClient;
    const now = new Date("2026-12-13T00:00:00Z");
    expect(await saveRules(client, "u1", DEFAULT_RULES, now)).toEqual({ ok: true });
    const rows = args[0] as { user_id: string; updated_at: string }[];
    expect(rows).toHaveLength(6);
    expect(rows.every((x) => x.user_id === "u1" && x.updated_at === now.toISOString())).toBe(true);
    expect(args[1]).toEqual({ onConflict: "user_id,type" });
  });
  it("失敗したらエラーを返す", async () => {
    const client = {
      from: () => ({ upsert: async () => ({ error: { message: "x" } }) }),
    } as unknown as SupabaseClient;
    expect((await saveRules(client, "u1", DEFAULT_RULES)).ok).toBe(false);
  });
});
