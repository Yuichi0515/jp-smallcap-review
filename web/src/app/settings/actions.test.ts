import { describe, expect, it, vi } from "vitest";

const upsert = vi.fn(async () => ({ error: null }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({
      select: async () => ({ data: [], error: null }),
      upsert,
    }),
  })),
}));

import { saveSettings, type SettingsFormState } from "./actions";

const initial: SettingsFormState = { errors: {}, message: null };

function form(stop: string, ratio: string): FormData {
  const fd = new FormData();
  for (const t of ["stop_loss", "target", "new_candidate", "kiyohara_change", "volume_surge", "review_due", "catalyst_activist", "catalyst_kiyohara_realistic", "catalyst_tob", "catalyst_dividend", "earnings_date", "hypothesis_break", "disclosure_earnings", "disclosure_large_holding", "hypothesis_check", "backtest_done"]) {
    fd.set(t + ".enabled", "on");
    fd.set(t + ".priority", "mid");
  }
  fd.set("stop_loss.near_stop_pct", stop);
  fd.set("volume_surge.ratio", ratio);
  fd.set("review_due.weekly_weekday", "4");
  return fd;
}

describe("/settings の保存", () => {
  it("範囲外のしきい値と倍率は保存せず、検証のメッセージを返す（受け入れ条件）", async () => {
    upsert.mockClear();
    const r = await saveSettings(initial, form("0", "0.5"));
    expect(r.errors["stop_loss.near_stop_pct"]).toBeTruthy();
    expect(r.errors["volume_surge.ratio"]).toBeTruthy();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("正しい入力は 16 種類すべてを保存する（受け入れ条件）", async () => {
    upsert.mockClear();
    const r = await saveSettings(initial, form("5", "4"));
    expect(r.message).toBe("保存しました");
    expect(upsert).toHaveBeenCalledTimes(1);
    const rows = (upsert.mock.calls[0] as unknown as [unknown[]])[0];
    expect(rows).toHaveLength(16);
  });
});
