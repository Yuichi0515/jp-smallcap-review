import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    throw new Error("DB には触らない");
  }),
}));

import { previewCsv, previewManual, saveHoldings, type ImportFormState } from "./actions";

const initial: ImportFormState = { error: null, rows: null, overLimit: false, done: null };

describe("/import の操作", () => {
  it("読めない CSV は、足りない列を理由として返す（受け入れ条件: 読めないファイル）", async () => {
    // サンプル（Shift_JIS）の見出し「取得単価」を同じ長さの別の文字に置き換える
    const bytes = new Uint8Array(readFileSync("tests/fixtures/sbi_portfolio_sample.csv"));
    const target = [0x8e, 0xe6, 0x93, 0xbe, 0x92, 0x50, 0x89, 0xbf];
    for (let i = 0; i + target.length <= bytes.length; i++) {
      if (target.every((b, j) => bytes[i + j] === b)) bytes.fill(0x58, i, i + target.length);
    }
    const fd = new FormData();
    fd.set("file", new File([bytes], "holdings.csv", { type: "text/csv" }));
    const r = await previewCsv(initial, fd);
    expect(r.error).toContain("列が足りません");
    expect(r.error).toContain("取得単価");
    expect(r.rows).toBeNull();
  });

  it("ファイル未選択は理由を返す", async () => {
    const r = await previewCsv(initial, new FormData());
    expect(r.error).toBe("CSV ファイルを選んでください");
  });

  it("手入力の株数が不正なら理由を返す（受け入れ条件: 手入力フォーム）", async () => {
    const fd = new FormData();
    fd.set("code", "1234");
    fd.set("shares", "0");
    fd.set("price", "100");
    const r = await previewManual(initial, fd);
    expect(r.error).toContain("株数");
  });

  it("保存する内容が空なら保存しない", async () => {
    const fd = new FormData();
    fd.set("rows", "[]");
    const r = await saveHoldings(initial, fd);
    expect(r.error).toBe("保存する銘柄がありません");
    expect(r.done).toBeNull();
  });
});
