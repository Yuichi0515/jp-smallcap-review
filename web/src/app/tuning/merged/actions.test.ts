import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MERGED_PARAMS } from "@/lib/screening/merged";

const saveVersion = vi.fn<(...a: unknown[]) => Promise<{ ok: true; version: number }>>();
const activateVersion = vi.fn<(...a: unknown[]) => Promise<{ ok: true }>>();
const loadMergedVersions = vi.fn<(...a: unknown[]) => Promise<unknown[]>>();
const redirect = vi.fn<(to: string) => void>();

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/tuning/store", () => ({
  saveVersion: (...a: unknown[]) => saveVersion(...a),
  activateVersion: (...a: unknown[]) => activateVersion(...a),
}));
vi.mock("@/lib/tuning/merged", async (orig) => ({
  ...(await orig<typeof import("@/lib/tuning/merged")>()),
  loadMergedVersions: (...a: unknown[]) => loadMergedVersions(...a),
}));

import { activateMergedTuning, saveMergedTuning } from "./actions";

const initial = { errors: {}, message: null };

/** 初期値と同じ内容のフォームを作る。 */
function form(over: Record<string, string> = {}): FormData {
  const fd = new FormData();
  const d = DEFAULT_MERGED_PARAMS;
  for (const [k, v] of Object.entries(d.universe)) {
    if (k === "markets") for (const m of d.universe.markets) fd.append("universe.markets", m);
    else fd.set(`universe.${k}`, String(v));
  }
  for (const [n, c] of Object.entries(d.merged.conditions)) {
    fd.set(`conditions.${n}.mode`, c.mode);
    if (c.min !== undefined) fd.set(`conditions.${n}.min`, String(c.min));
    fd.set(`conditions.${n}.penalty`, String(c.penalty));
  }
  for (const [n, f] of Object.entries(d.merged.future)) {
    for (const [k, v] of Object.entries(f)) fd.set(`future.${n}.${k}`, String(v));
  }
  for (const [n, w] of Object.entries(d.merged.weights)) fd.set(`weights.${n}`, String(w));
  fd.set("top_n", String(d.merged.top_n));
  for (const [k, v] of Object.entries(over)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  loadMergedVersions.mockResolvedValue([]);
  saveVersion.mockResolvedValue({ ok: true, version: 1 });
  activateVersion.mockResolvedValue({ ok: true });
});

describe("/tuning/merged の保存", () => {
  it("版が 1 つも無いとき、初期値のフォームを保存すると v1 ができる（受け入れ条件）", async () => {
    await saveMergedTuning(initial, form());
    expect(saveVersion).toHaveBeenCalledTimes(1);
    expect(saveVersion.mock.calls[0][1]).toBe("merged");
    expect(redirect).toHaveBeenCalledWith("/tuning/merged?version=1");
  });

  it("入力の誤りは、その項目のキーで日本語のメッセージを返し、保存しない（受け入れ条件）", async () => {
    const r = await saveMergedTuning(
      initial,
      form({ "conditions.growth_rate.min": "abc", "conditions.per.mode": "x", top_n: "0" }),
    );
    expect(r.errors["conditions.growth_rate.min"]).toBe("数値で入力してください");
    expect(r.errors["conditions.per.mode"]).toContain("選んでください");
    expect(r.errors["top_n"]).toBeTruthy();
    expect(saveVersion).not.toHaveBeenCalled();
  });

  it("保存すると元の版を変えず、新しい版として保存する。元の版が無ければ保存しない（受け入れ条件）", async () => {
    const base = {
      id: "b1",
      version: 3,
      params: structuredClone(DEFAULT_MERGED_PARAMS),
      isActive: true,
      note: null,
      createdAt: "2026-01-01T00:00:00Z",
    };
    loadMergedVersions.mockResolvedValue([base]);
    const fd = form({ base_id: "b1", "conditions.growth_rate.min": "0.2", note: " 試し " });
    await saveMergedTuning(initial, fd);
    const params = saveVersion.mock.calls[0][2] as typeof DEFAULT_MERGED_PARAMS;
    expect(params.merged.conditions.growth_rate.min).toBe(0.2);
    expect(saveVersion.mock.calls[0][3]).toBe(" 試し ");
    expect(base.params.merged.conditions.growth_rate.min).toBe(0.1);

    saveVersion.mockClear();
    const r = await saveMergedTuning(initial, form({ base_id: "zzz" }));
    expect(r.message).toBe("元の版が見つかりません");
    expect(saveVersion).not.toHaveBeenCalled();
  });

  it("選んだ版を有効にできる（受け入れ条件）", async () => {
    const fd = new FormData();
    fd.set("id", "11111111-1111-1111-1111-111111111111");
    const r = await activateMergedTuning(initial, fd);
    expect(r.message).toBeNull();
    expect(activateVersion.mock.calls[0][1]).toBe("merged");
  });
});
