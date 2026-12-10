/** ログインしていなくても開けるパス */
export const PUBLIC_PATHS = ["/login"] as const;

/**
 * リクエストのパスとログイン状態から、転送先を決める。転送しないときは null を返す。
 *
 * - 未ログインで保護されたページ → /login?next=<元のパス>
 * - ログイン済みで /login → next（安全なときだけ）か /
 */
export function decideRedirect(
  pathname: string,
  search: string,
  loggedIn: boolean,
): string | null {
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!loggedIn && !isPublic) {
    return `/login?next=${encodeURIComponent(pathname + search)}`;
  }
  if (loggedIn && isPublic) {
    const next = new URLSearchParams(search).get("next");
    return safeNextPath(next);
  }
  return null;
}

/** ログイン後の戻り先。サイト内の相対パスだけを許し、それ以外は / にする（外部サイトへの転送を防ぐ）。 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return "/";
  }
  // タブ、改行などの制御文字を含む値は、ブラウザが解釈を変えるおそれがあるので使わない。
  if (/[\u0000-\u001f\u007f]/.test(next)) {
    return "/";
  }
  return next;
}
