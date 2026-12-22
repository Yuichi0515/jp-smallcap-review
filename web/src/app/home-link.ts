/** ホームへ戻るリンクを出すかどうか。ホームとログイン画面では出さない。 */
export function showHomeLink(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return path !== "/" && path !== "/login";
}
