/**
 * Web から Supabase に接続するための公開設定を環境変数から読む。
 *
 * 使うのは公開してよい鍵（publishable key、旧 anon key）だけ。
 * service_role の鍵は Web に絶対に入れない（RLS を素通りするため）。
 */
export type SupabasePublicEnv = { url: string; key: string };

export function readSupabasePublicEnv(
  env: Record<string, string | undefined> = {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  },
): SupabasePublicEnv {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const missing = [
    !url && "NEXT_PUBLIC_SUPABASE_URL",
    !key && "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  ].filter(Boolean);
  if (missing.length > 0) {
    // 値そのものは出さず、足りない変数名だけを伝える
    throw new Error(`環境変数が設定されていません: ${missing.join(", ")}`);
  }
  if (key!.startsWith("sb_secret_")) {
    throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY に秘密の鍵が入っています。公開用の鍵に替えてください");
  }
  return { url: url!, key: key! };
}
