import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { DEFAULT_RULES } from "./defaults";
import { loadRules } from "./store";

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
