import Link from "next/link";
import { loadTargets, type TargetCompany } from "@/lib/analysis/targets";
import { analysisHref, formatExcludeReasons, formatPick } from "@/lib/analysis/targets-format";
import { toJstDate } from "@/lib/stocks/holders";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";

function CompanyLine({ c }: { c: TargetCompany }) {
  return (
    <>
      <Link href={analysisHref(c.code)}>
        {stockLabel(c.name, c.code)}（{c.code}）
      </Link>{" "}
      {c.picks.map((p) => `${formatPick(p)}`).join("、")}
    </>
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
      <section>
        <h2>今日の分析対象</h2>
        <p>今日の分析対象を読み込めませんでした</p>
      </section>
    );
  }

  return (
    <section>
      <h2>今日の分析対象</h2>
      {result.targets.length === 0 ? (
        <p>今日の分析対象はありません</p>
      ) : (
        <ul>
          {result.targets.map((c) => (
            <li key={c.code}>
              <CompanyLine c={c} />
            </li>
          ))}
        </ul>
      )}
      {result.excluded.length > 0 ? (
        <details>
          <summary>外した会社（{result.excluded.length} 社）</summary>
          <ul>
            {result.excluded.map((c) => (
              <li key={c.code}>
                <CompanyLine c={c} />（外した理由: {formatExcludeReasons(c.reasons)}）
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
