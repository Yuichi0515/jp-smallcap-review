import type { Metadata } from "next";
import { Zen_Kaku_Gothic_New } from "next/font/google";
import { Suspense } from "react";
import { loadUnreadCount } from "@/lib/notifications/store";
import { createClient } from "@/lib/supabase/server";
import "./globals.css";
import { SiteHeader } from "./site-header";

// 日本語の書体は大きいので、先読みはせず、使う文字の分だけ読み込ませる
const zenKaku = Zen_Kaku_Gothic_New({
  weight: ["400", "500", "700"],
  preload: false,
  display: "swap",
  variable: "--font-zen-kaku",
});

export const metadata: Metadata = {
  title: "小型株の観察と検証",
  robots: { index: false, follow: false },
};

/** 未読の通知の件数。0 件のときは何も出さない。 */
async function UnreadBadge() {
  const unread = await loadUnreadCount(await createClient());
  return unread > 0 ? <span className="badge">{unread}</span> : null;
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja" className={zenKaku.variable}>
      <body>
        <SiteHeader
          unread={
            <Suspense fallback={null}>
              <UnreadBadge />
            </Suspense>
          }
        />
        {children}
      </body>
    </html>
  );
}
