import Link from "next/link";
import { formatQty } from "@/lib/home/format";
import type { HoldingRow } from "@/lib/home/load";
import { holdingStatus } from "@/lib/home/tasks";
import { PriceRuler, ProfitText } from "../../price-figure";
import styles from "./stock.module.css";

/** 持っている会社の、今の損益と位置、買った理由。 */
export function HoldingSummary({ h }: { h: HoldingRow }) {
  return (
    <section className={styles.holding}>
      <div>
        <ProfitText h={h} />
        <span>{[formatQty(h.profit.qty), holdingStatus(h)].filter(Boolean).join("、")}</span>
      </div>
      <PriceRuler holding={h} big />
      {h.hypothesis ? (
        <>
          <h3>買った理由</h3>
          <p>{h.hypothesis.body}</p>
          <Link href={`/hypotheses/${h.hypothesis.id}`}>仮説と計画を見る</Link>
        </>
      ) : null}
    </section>
  );
}
