import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { readSupabasePublicEnv } from "./env";

/** サーバー側（Server Component、Server Action）で使う Supabase クライアント。ログイン中のユーザーの権限で動く。 */
export async function createClient() {
  const cookieStore = await cookies();
  const { url, key } = readSupabasePublicEnv();
  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Component からは cookie を書けない。セッションの更新は proxy.ts が行う。
        }
      },
    },
  });
}
