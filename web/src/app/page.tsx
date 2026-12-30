import Link from "next/link";
import { formatYen } from "@/lib/candidates/format";
import { formatPrice, formatProfit, formatQty } from "@/lib/home/format";
import { loadHome } from "@/lib/home/load";
import { stockLabel } from "@/lib/stocks/label";
import { loadUnreadCount } from "@/lib/notifications/store";
import { createClient } from "@/lib/supabase/server";
import { logout } from "./actions";

function pct(v: number | null | undefined): string {
  return v === null || v === undefined ? "-" : `${(v * 100).toFixed(1)}%`;
}

/** ホーム。資金の使い方、保有、今日の候補を 1 画面で見せる。 */
export default async function HomePage() {
  const supabase = await createClient();
  const [claimsRes, home, unread] = await Promise.all([
    supabase.auth.getClaims(),
    loadHome(supabase),
    loadUnreadCount(supabase),
  ]);
  const email = claimsRes.data?.claims.email;

  return (
    <main>
      <h1>ホーム</h1>
      <p>ログイン中: {email}</p>
      <nav aria-label="メニュー">
        <Link href="/hypotheses" style={{ marginRight: "1rem" }}>
          仮説
        </Link>
        <Link href="/candidates" style={{ marginRight: "1rem" }}>
          候補
        </Link>
        <Link href="/tuning" style={{ marginRight: "1rem" }}>
          チューニング
        </Link>
        <Link href="/reviews" style={{ marginRight: "1rem" }}>
          振り返り
        </Link>
        <Link href="/proposals" style={{ marginRight: "1rem" }}>
          改善提案
        </Link>
        <Link href="/import"style={{ marginRight: "1rem" }}>
          保有の取り込み
        </Link>
        <Link href="/settings" style={{ marginRight: "1rem" }}>
          設定
        </Link>
        <Link href="/notifications">通知（未読 {unread}）</Link>
      </nav>

      <h2>資金</h2>
      <p>
        使っている額: {formatYen(home.used)} / {formatYen(home.capital)}
      </p>
      <p>
        保有銘柄数: {home.holdingCount} / {home.maxPositions}
      </p>

      <h2>保有</h2>
      {home.holdings.length === 0 ? (
        <p>保有はありません</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ whiteSpace: "nowrap" }}>
            <thead>
              <tr>
                <th>銘柄</th>
                <th>購入株価</th>
                <th>株数</th>
                <th>現在値</th>
                <th>損益</th>
                <th>損切りライン</th>
                <th>損切りまで</th>
                <th>目標まで</th>
                <th>状態</th>
              </tr>
            </thead>
            <tbody>
              {home.holdings.map((h) => {
                const d = h.distance;
                const alert = d !== null && (d.nearStop || d.stopBroken || d.targetReached);
                const state = d?.stopBroken
                  ? "損切り割れ"
                  : d?.nearStop
                    ? "損切り接近"
                    : d?.targetReached
                      ? "目標到達"
                      : "";
                return (
                  <tr
                    key={h.code}
                    style={
                      alert
                        ? {
                            fontWeight: "bold",
                            background: d?.targetReached && !d.nearStop ? "#e6f4ea" : "#fde8e8",
                          }
                        : undefined
                    }
                  >
                    <td>
                      <Link href={`/stocks/${encodeURIComponent(h.code)}`}>{stockLabel(h.name, h.code)}</Link>
                    </td>
                    <td>{formatPrice(h.entry)}</td>
                    <td>{formatQty(h.profit.qty)}</td>
                    <td>{formatPrice(h.close)}</td>
                    <td>{formatProfit(h.profit.profitYen, h.profit.profitRate)}</td>
                    <td>{h.stop === null ? "-" : `${Math.round(h.stop)}円`}</td>
                    <td>{pct(d?.stopDistance)}</td>
                    <td>{pct(d?.targetDistance)}</td>
                    <td>{state}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p>現在値は最新の終値です。損益に手数料と税金は含みません。</p>
        </div>
      )}

      <h2>今日の候補</h2>
      <p>
        {home.runDate ?? "未実行"}: {home.candidateCount} 件 <Link href="/candidates">候補を見る</Link>
      </p>

      <form action={logout}>
        <button type="submit">ログアウト</button>
      </form>
    </main>
  );
}
