import Link from "next/link";
import { loadTargets } from "@/lib/analysis/targets";
import { formatYen } from "@/lib/candidates/format";
import { formatProfit, formatQty } from "@/lib/home/format";
import { type HoldingRow, loadHome } from "@/lib/home/load";
import { buildTasks, holdingStatus, sortByUrgency } from "@/lib/home/tasks";
import { loadUnreadCount } from "@/lib/notifications/store";
import { toJstDate } from "@/lib/stocks/holders";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";
import styles from "./home.module.css";
import { PriceChart, PriceRuler } from "./price-figure";

function NameAndStatus({ h }: { h: HoldingRow }) {
  return (
    <div>
      <Link className={styles.name} href={`/stocks/${encodeURIComponent(h.code)}`}>
        {stockLabel(h.name, h.code)}
      </Link>
      <span className={styles.status}>{holdingStatus(h)}</span>
    </div>
  );
}

function ProfitText({ h }: { h: HoldingRow }) {
  const [yen, rate] = formatProfit(h.profit.profitYen, h.profit.profitRate).split("（");
  const tone = (h.profit.profitYen ?? 0) < 0 ? styles.loss : styles.gain;
  return (
    <div className={`${styles.profit} ${tone}`}>
      {yen}
      <small>{rate?.replace("）", "")}</small>
    </div>
  );
}

/** 保有が 1 銘柄のとき。グラフを大きく出し、買った理由も見せる。 */
function SingleHolding({ h }: { h: HoldingRow }) {
  return (
    <div className={styles.single}>
      <div>
        <NameAndStatus h={h} />
        <ProfitText h={h} />
        <small>{formatQty(h.profit.qty)}</small>
      </div>
      <div>
        <PriceChart holding={h} height={180} />
        <small>点線は購入株価</small>
      </div>
      <div className={styles.wide}>
        <PriceRuler holding={h} big />
      </div>
      {h.hypothesis ? (
        <div className={styles.wide}>
          <h3>買った理由</h3>
          <p className={styles.reason}>{h.hypothesis.body}</p>
          <Link href={`/hypotheses/${h.hypothesis.id}`}>仮説と計画を見る</Link>
        </div>
      ) : null}
    </div>
  );
}

/** ホーム。今日やることを上に、保有の様子をその下に出す。 */
export default async function HomePage() {
  const supabase = await createClient();
  const [home, targets, unread] = await Promise.all([
    loadHome(supabase),
    // 分析対象が読めなくても、保有は見られるようにする。
    loadTargets(supabase, toJstDate(new Date().toISOString())).catch(() => null),
    loadUnreadCount(supabase),
  ]);
  const holdings = sortByUrgency(home.holdings);
  const tasks = buildTasks(holdings, targets?.targets ?? [], unread);
  const total = formatProfit(holdings.reduce((s, h) => s + (h.profit.profitYen ?? 0), 0), 0).split("（")[0];

  return (
    <main>
      <section className={styles.tasks}>
        <h1>{tasks.length > 0 ? `今日やること ${tasks.length} つ` : "今日やることはありません"}</h1>
        <ul>
          {tasks.map((t) => (
            <li key={t.title} className={t.urgent ? styles.urgent : undefined}>
              <div>
                <strong>{t.title}</strong>
                {t.detail}
              </div>
              <Link href={t.href}>{t.action}</Link>
            </li>
          ))}
        </ul>
        {targets === null ? <small>今日分析する会社を読み込めませんでした</small> : null}
      </section>

      <div className={styles.heading}>
        <h2>{holdings.length === 0 ? "保有はありません" : `保有 ${holdings.length} 銘柄`}</h2>
        {holdings.length > 1 ? <span>損益の合計 {total}</span> : null}
      </div>
      {holdings.length === 1 ? (
        <SingleHolding h={holdings[0]} />
      ) : (
        <ul className={styles.holdings}>
          {holdings.map((h) => (
            <li key={h.code} className={h.distance?.nearStop ? styles.alert : undefined}>
              <NameAndStatus h={h} />
              <ProfitText h={h} />
              <PriceChart holding={h} height={56} />
              <PriceRuler holding={h} />
            </li>
          ))}
        </ul>
      )}

      <p className={styles.note}>
        使っている資金は {formatYen(home.used)} / {formatYen(home.capital)} です。
        <Link href="/candidates">候補 {home.candidateCount} 件</Link>（{home.runDate ?? "未実行"}）
        <br />
        現在値は最新の終値です。損益に手数料と税金は含みません。
      </p>
    </main>
  );
}
