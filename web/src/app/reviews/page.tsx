import { loadHome } from "@/lib/home/load";
import { loadHypotheses } from "@/lib/hypotheses/load";
import { loadReviews } from "@/lib/reviews/store";
import { buildSummary, inPeriod } from "@/lib/reviews/summary";
import { defaultPeriod } from "@/lib/reviews/validate";
import { createClient } from "@/lib/supabase/server";
import { AiResultForm, CopyButton, ReviewForm } from "./review-forms";

/** 週次の振り返り。新しい順に出し、分析用の文章のコピーと結果の貼り戻しができる。 */
export default async function ReviewsPage() {
  const supabase = await createClient();
  const [reviews, hypotheses, home] = await Promise.all([
    loadReviews(supabase),
    loadHypotheses(supabase),
    loadHome(supabase),
  ]);
  const period = defaultPeriod(new Date().toISOString().slice(0, 10));

  return (
    <main>
      <h1>振り返り</h1>
      <h2>今週の振り返りを書く</h2>
      <ReviewForm start={period.start} end={period.end} />

      <h2>これまでの振り返り</h2>
      {reviews.length === 0 ? <p>ありません</p> : null}
      {reviews.map((r) => {
        const summary = buildSummary({
          periodStart: r.periodStart,
          periodEnd: r.periodEnd,
          body: r.body,
          hypotheses: inPeriod(hypotheses, r.periodStart, r.periodEnd),
          holdings: home.holdings,
        });
        return (
          <section key={r.id}>
            <h3>
              {r.periodStart} 〜 {r.periodEnd}
            </h3>
            <p style={{ whiteSpace: "pre-wrap" }}>{r.body}</p>
            <CopyButton text={summary} />
            <details>
              <summary>コピーする文章を見る</summary>
              <pre style={{ whiteSpace: "pre-wrap" }}>{summary}</pre>
            </details>
            {r.aiResult ? (
              <>
                <h4>AI の分析結果</h4>
                <p style={{ whiteSpace: "pre-wrap" }}>{r.aiResult}</p>
              </>
            ) : null}
            <AiResultForm id={r.id} current={r.aiResult} />
          </section>
        );
      })}
    </main>
  );
}
