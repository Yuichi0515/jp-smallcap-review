import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadPriceChange } from "./price";

/** 作成日で絞った問い合わせには start を、絞らない問い合わせには now を返す偽の Supabase。 */
function fake(start: unknown[], now: unknown[], error: unknown = null) {
  const client = {
    from() {
      let data = now;
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data, error }).then(res),
      };
      for (const op of ["select", "eq", "gt", "order", "limit"]) q[op] = () => q;
      q.lte = (column: string, until: string) => {
        expect([column, until]).toEqual(["trade_date", "2026-11-14"]);
        data = start;
        return q;
      };
      return q;
    },
  };
  return client as unknown as SupabaseClient;
}

describe("loadPriceChange", () => {
  it("作成日の終値と最新の終値を比べる", async () => {
    const r = await loadPriceChange(fake([{ close: "1000" }], [{ close: 1100 }]), "1111", "2026-11-14");
    expect(r).toMatchObject({ start: 1000, now: 1100 });
    expect(r?.rate).toBeCloseTo(0.1, 6);
  });

  it("どちらかの株価が無ければ null、読めなければ例外", async () => {
    expect(await loadPriceChange(fake([], [{ close: 1100 }]), "1111", "2026-11-14")).toBeNull();
    await expect(loadPriceChange(fake([], [], { message: "boom" }), "1111", "2026-11-14")).rejects.toThrow("boom");
  });
});
