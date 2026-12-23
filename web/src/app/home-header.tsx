"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { showHomeLink } from "./home-link";

/** 画面の上に残る「← ホームへ」のリンク。ホームとログインでは出さない。 */
export function HomeHeader() {
  const pathname = usePathname();
  if (!showHomeLink(pathname)) return null;
  return (
    <header
      style={{
        position: "sticky",
        top: 0,
        zIndex: 10,
        background: "Canvas",
        color: "CanvasText",
        padding: "8px 0",
      }}
    >
      <Link href="/">← ホームへ</Link>
    </header>
  );
}
