"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { logout } from "./actions";
import { isCurrent, MAIN_NAV, OTHER_NAV, showHeader } from "./nav";

/** すべての画面の上に出すメニュー。ログイン画面では出さない。unread は未読の件数の表示。 */
export function SiteHeader({ unread }: { unread: ReactNode }) {
  const pathname = usePathname();
  if (!showHeader(pathname)) return null;
  const link = ({ href, label }: { href: string; label: string }) => (
    <Link key={href} href={href} aria-current={isCurrent(href, pathname) ? "page" : undefined}>
      {label}
    </Link>
  );
  return (
    <header className="site-header">
      <nav aria-label="メニュー">
        {MAIN_NAV.map(link)}
        {/* 画面を移ったら閉じるよう、パスごとに作り直す */}
        <details key={pathname}>
          <summary data-current={OTHER_NAV.some((n) => isCurrent(n.href, pathname)) || undefined}>
            その他
          </summary>
          <div className="menu">
            {OTHER_NAV.map(link)}
            <form action={logout}>
              <button type="submit">ログアウト</button>
            </form>
          </div>
        </details>
      </nav>
      <Link href="/notifications" aria-current={isCurrent("/notifications", pathname) ? "page" : undefined}>
        通知{unread}
      </Link>
    </header>
  );
}
