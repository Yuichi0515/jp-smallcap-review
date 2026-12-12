import { loadReviews } from "@/lib/reviews/store";
import { defaultPeriod } from "@/lib/reviews/validate";
import { createClient } from "@/lib/supabase/server";
import { ReviewForm } from "./review-forms";

/** 週次の振り返り。新しい順に一覧し、今週の分を書ける。 */
export default async function ReviewsPage() {
  const supabase = await createClient();
  const reviews = await loadReviews(supabase);
  const period = defaultPeriod(new Date().toISOString().slice(0, 10));

  return (
    <main>
      <h1>振り返り</h1>
      <h2>今週の振り返りを書く</h2>
      <ReviewForm start={period.start} end={period.end} />

      <h2>これまでの振り返り</h2>
      {reviews.length === 0 ? <p>ありません</p> : null}
      {reviews.map((r) => (
        <section key={r.id}>
          <h3>
            {r.periodStart} 〜 {r.periodEnd}
          </h3>
          <p style={{ whiteSpace: "pre-wrap" }}>{r.body}</p>
        </section>
      ))}
    </main>
  );
}
