import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 個人用のため、検索エンジンに載らないようにする
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
  },
};

export default nextConfig;
