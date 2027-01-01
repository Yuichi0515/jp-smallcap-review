import { beforeEach, describe, expect, it, vi } from "vitest";

const search = vi.fn();
const add = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/candidates/manual", () => ({
  searchCompanies: (_: unknown, q: string) => search(q),
  addCompany: (_: unknown, code: string) => add(code),
  removeCompany: vi.fn(),
}));

import { type AddState, addCompanyAction } from "./actions";

const A = { code: "99310", name: "テスト商事", market: "スタンダード" };
const B = { code: "99340", name: "テスト商会", market: "グロース" };
const initial: AddState = { query: "", error: null, added: null, found: [] };
const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, x] of Object.entries(v)) fd.set(k, x);
  return fd;
};

beforeEach(() => {
  vi.clearAllMocks();
  add.mockResolvedValue({ ok: true });
});

describe("addCompanyAction", () => {
  it("1 社に決まれば、すぐ足す", async () => {
    search.mockResolvedValue([A]);
    expect(await addCompanyAction(initial, form({ query: "9931" }))).toEqual({ ...initial, added: A });
    expect(add).toHaveBeenCalledWith("99310");
  });
  it("複数あれば足さずに選択肢を返し、選ばれた会社を足す", async () => {
    search.mockResolvedValue([A, B]);
    const s = await addCompanyAction(initial, form({ query: "テスト" }));
    expect(s).toMatchObject({ query: "テスト", found: [A, B], added: null });
    expect(add).not.toHaveBeenCalled();
    expect(await addCompanyAction(s, form({ code: "99340" }))).toMatchObject({ added: B, found: [], query: "" });
    expect(add).toHaveBeenCalledWith("99340");
  });
  it("見つからない、空、保存の失敗は、足さずに理由を返す", async () => {
    search.mockResolvedValue([]);
    expect((await addCompanyAction(initial, form({ query: "ない" }))).error).toContain("見つかりません");
    expect((await addCompanyAction(initial, form({ query: " " }))).error).toContain("入れてください");
    search.mockResolvedValue([A]);
    add.mockResolvedValue({ ok: false, error: "保存できませんでした" });
    expect(await addCompanyAction(initial, form({ query: "9931" }))).toMatchObject({ added: null, query: "9931" });
  });
});
