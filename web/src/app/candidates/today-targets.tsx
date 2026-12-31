import Link from "next/link";
import { loadTargets, type TargetCompany } from "@/lib/analysis/targets";
import { analysisHref, formatExcludeReasons, formatPick, formatStreak, formatUnmet } from "@/lib/analysis/targets-format";
import { toJstDate } from "@/lib/stocks/holders";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";
import styles from "./candidates.module.css";

function CompanyLine({ c }: { c: TargetCompany }) {
  return (
    <div>
      <strong>{stockLabel(c.name, c.code)}</strong>（{c.code}）
      <small>{c.picks.map((p) => `${formatPick(p)}`).join("、")}</small>
    </div>
  );
}

/** 候補の画面の上に出す「今日の分析対象」の節。読み込みに失敗してもこの節だけに文を出す。 */
export async function TodayTargets() {
  let result;
  try {
    const supabase = await createClient();
    result = await loadTargets(supabase, toJstDate(new Date().toISOString()));
  } catch {
    return (
      <section className={styles.today}>
        <h2>今日分析する会社</h2>
        <p>今日分析する会社を読み込めませんでした</p>
      </section>
    );
  }

  return (
    <section className={styles.today}>
      <h2>今日分析する会社{result.targets.length > 0 ? ` ${result.targets.length} 社` : ""}</h2>
      {result.targets.length === 0 ? (
        <p>今日は、分析する会社はありません</p>
      ) : (
        <ul>
          {result.targets.map((c) => (
            <li key={c.code}>
              <CompanyLine c={c} />
              <small>{formatStreak(c.streak)}</small>
              <Link href={analysisHref(c.code)}>分析する</Link>
            </li>
          ))}
        </ul>
      )}
      {result.excluded.length > 0 ? (
        <details>
          <summary>外した会社 {result.excluded.length} 社と理由</summary>
          <ul>
            {result.excluded.map((c) => (
              <li key={c.code}>
                <CompanyLine c={c} />
                {formatExcludeReasons(c.reasons)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {result.waiting.length > 0 ? (
        <details>
          <summary>様子を見る会社 {result.waiting.length} 社</summary>
          <ul>
            {result.waiting.map((c) => (
              <li key={c.code}>
                <CompanyLine c={c} />
                {formatUnmet(c.unmet, c.streak)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
