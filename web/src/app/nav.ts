/** 上のメニューに常に出す画面。 */
export const MAIN_NAV = [
  { href: "/", label: "ホーム" },
  { href: "/candidates", label: "候補" },
  { href: "/hypotheses", label: "仮説" },
  { href: "/reviews", label: "振り返り" },
] as const;

/** 「その他」の中に入れる画面。 */
export const OTHER_NAV = [
  { href: "/proposals", label: "改善提案" },
  { href: "/tuning", label: "チューニング" },
  { href: "/import", label: "保有の取り込み" },
  { href: "/settings", label: "設定" },
] as const;

/** メニューを出すかどうか。ログイン画面では出さない。 */
export function showHeader(pathname: string | null | undefined): boolean {
  return !!pathname && pathname.replace(/\/+$/, "") !== "/login";
}

/** 今の画面がメニューのどの項目に当たるか。銘柄の画面は候補から開くので「候補」にする。 */
export function isCurrent(href: string, pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  return under(href) || (href === "/candidates" && under("/stocks"));
}
