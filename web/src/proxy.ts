import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { decideRedirect } from "@/lib/auth/redirect";
import { readSupabasePublicEnv } from "@/lib/supabase/env";

/** すべてのページの前に動き、ログインのセッションを更新して、未ログインなら /login に送る。 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { url, key } = readSupabasePublicEnv();
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getClaims はトークンの署名を検証する（非対称鍵なら手元で、対称鍵なら Auth に問い合わせる）。
  // getSession は署名を検証しないので判定に使わない。
  const { data, error } = await supabase.auth.getClaims();
  const loggedIn = !error && data !== null;

  const { pathname, search } = request.nextUrl;
  const to = decideRedirect(pathname, search, loggedIn);
  if (to) {
    const redirect = NextResponse.redirect(new URL(to, request.url));
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return redirect;
  }
  return response;
}

export const config = {
  // 画像や静的ファイルには動かさない
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
