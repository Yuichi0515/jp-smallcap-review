import type { Metadata } from "next";
import "./globals.css";
import { HomeHeader } from "./home-header";

export const metadata: Metadata = {
  title: "小型株の観察と検証",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body>
        <HomeHeader />
        {children}
      </body>
    </html>
  );
}
