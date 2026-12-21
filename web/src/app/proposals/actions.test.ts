import { describe, expect, it, vi } from "vitest";

const insert = vi.fn<(row: unknown) => Promise<{ error: null }>>(async () => ({ error: null }));
const updateEq2 = {
  select: async () => ({ data: [{ id: "p1" }], error: null }),
};
const update = vi.fn<(row: unknown) => unknown>(() => ({ eq: () => ({ eq: () => updateEq2 }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    from: () => ({ insert, update }),
  })),
}));

import { createProposal, decideProposalAction } from "./actions";

const initial = { error: null };

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

describe("/proposals の server action", () => {
  it("貼り戻しのフォームの値を store に渡して保存する（受け入れ条件）", async () => {
    insert.mockClear();
    const r = await createProposal(
      initial,
      form({ periodMonth: "2026-12", target: "screening", body: " 案 " }),
    );
    expect(r.error).toBeNull();
    expect(insert).toHaveBeenCalledWith({
      period_month: "2026-12",
      target: "screening",
      body: "案",
      status: "proposed",
    });
  });

  it("入力が不正なら保存せず、日本語のエラーを返す（受け入れ条件）", async () => {
    insert.mockClear();
    const r = await createProposal(initial, form({ periodMonth: "2026-12", target: "x", body: "案" }));
    expect(r.error).toBe("対象を選んでください");
    expect(insert).not.toHaveBeenCalled();
  });

  it("採用の値と理由を store に渡して更新する（受け入れ条件）", async () => {
    update.mockClear();
    const r = await decideProposalAction(initial, form({ id: "p1", decision: "adopted", note: "良い" }));
    expect(r.error).toBeNull();
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: "adopted", decision_note: "良い" }));
  });

  it("理由が空なら更新せず、エラーを返す（受け入れ条件）", async () => {
    update.mockClear();
    const r = await decideProposalAction(initial, form({ id: "p1", decision: "rejected", note: " " }));
    expect(r.error).toBe("理由を入力してください");
    expect(update).not.toHaveBeenCalled();
  });
});
