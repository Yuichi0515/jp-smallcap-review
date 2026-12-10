import { describe, expect, it } from "vitest";
import { readSupabasePublicEnv } from "./env";

describe("readSupabasePublicEnv", () => {
  it("URL と公開用の鍵がそろっていれば返す", () => {
    expect(
      readSupabasePublicEnv({
        NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abc",
      }),
    ).toEqual({ url: "https://x.supabase.co", key: "sb_publishable_abc" });
  });

  it("足りない変数名だけをエラーに出す", () => {
    expect(() => readSupabasePublicEnv({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" })).toThrow(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    );
  });

  it("秘密の鍵が入っていたら止め、値はエラーに出さない", () => {
    let message = "";
    try {
      readSupabasePublicEnv({
        NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_DO_NOT_LEAK",
      });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("秘密の鍵");
    expect(message).not.toContain("DO_NOT_LEAK");
  });
});
