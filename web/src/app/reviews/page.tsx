import Link from "next/link";
import { loadHome } from "@/lib/home/load";
import { loadHypotheses } from "@/lib/hypotheses/load";
import { loadReviewTargets, reviewPeriod, todayJst } from "@/lib/reviews/ai-data";
import {
  ACTION_LABELS,
  buildReviewPrompt,
  type ReviewAnswer,
  readReviewAnswer,
  STATE_LABELS,
} from "@/lib/reviews/ai-prompt";
import { loadReviews } from "@/lib/reviews/store";
import { buildSummary, inPeriod } from "@/lib/reviews/summary";
import { defaultPeriod } from "@/lib/reviews/validate";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";
import stock from "../stocks/[code]/stock.module.css";
import { AiResultForm, AiReviewForm, CopyButton, ReviewForm } from "./review-forms";
import styles from "./reviews.module.css";

/** 定期的な振り返り。文章をコピーして Claude に貼り、答えを貼り戻す。過去の振り返りは新しい順に出す。 */
export default async function ReviewsPage() {
  const supabase = await createClient();
  const today = todayJst();
  const [reviews, hypotheses, home, data] = await Promise.all([
    loadReviews(supabase),
    loadHypotheses(supabase),
    loadHome(supabase),
    // 文章を作れなくても、過去の振り返りは出す
    loadReviewTargets(supabase, today).catch(() => null),
  ]);
  const week = defaultPeriod(today);
  const period = reviewPeriod(reviews, today);
  const answers = new Map(reviews.map((r) => [r.id, readReviewAnswer(r.aiResult)]));
  const previous = reviews.map((r) => answers.get(r.id)).find((a) => a) ?? null;
  const prompt = data && buildReviewPrompt({ periodStart: period.start, periodEnd: period.end, ...data, previous });
  const count = data ? data.targets.length + data.otherHoldings.length : 0;
  const names = new Map<string, string | null>([...home.holdings, ...hypotheses].map((h) => [h.code, h.name]));

  return (
    <main>
      <h1>振り返り</h1>
      <section className={stock.analysis}>
        <h2>Claude に振り返ってもらう</h2>
        <p>
          {period.start} 〜 {period.end} の分です。検証中の仮説と保有の {count} 社を、今の事実と比べます。
        </p>
        <ol>
          <li>
            <h3>1. 文章をコピーする</h3>
            {prompt ? (
              <>
                <div className={stock.copy}>
                  <CopyButton text={prompt} label="振り返り用の文章をコピー" />
                </div>
                <details>
                  <summary>コピーする文章を見る</summary>
                  <pre style={{ whiteSpace: "pre-wrap" }}>{prompt}</pre>
                </details>
              </>
            ) : (
              <p>振り返り用の文章を作れませんでした。画面を読み込み直してください。</p>
            )}
          </li>
          <li>
            <h3>2. Claude に貼って答えをもらう</h3>
            <p>コピーした文章を、新しい会話に貼り付けます。</p>
            <a className={stock.button} href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">
              Claude を開く
            </a>
          </li>
          <li>
            <h3>3. 答えを貼って保存する</h3>
            <AiReviewForm />
          </li>
        </ol>
      </section>

      <h2>これまでの振り返り</h2>
      {reviews.length === 0 ? <p>まだありません</p> : null}
      {reviews.map((r) => {
        const answer = answers.get(r.id);
        return (
          <section key={r.id} className={styles.review}>
            <h3>
              {r.periodStart} 〜 {r.periodEnd}
            </h3>
            {answer ? <Answer answer={answer} names={names} /> : null}
            {r.aiResult ? (
              <details open={!answer}>
                <summary>Claude の答えの全文</summary>
                <p className={styles.full}>{r.aiResult}</p>
              </details>
            ) : null}
            {r.body ? (
              <details open={!r.aiResult}>
                <summary>自分で書いた振り返り</summary>
                <p className={styles.full}>{r.body}</p>
                <CopyButton
                  text={buildSummary({
                    periodStart: r.periodStart,
                    periodEnd: r.periodEnd,
                    body: r.body,
                    hypotheses: inPeriod(hypotheses, r.periodStart, r.periodEnd),
                    holdings: home.holdings,
                  })}
                />
                <AiResultForm id={r.id} current={r.aiResult} />
              </details>
            ) : null}
          </section>
        );
      })}

      <details className={styles.review}>
        <summary>自分の言葉で振り返りを書く</summary>
        <ReviewForm start={week.start} end={week.end} />
      </details>
    </main>
  );
}

/** 会社ごとの結果と、学んだこと。仮説や計画は自動では変えないので、仮説の画面へのリンクを付ける。 */
function Answer({ answer, names }: { answer: ReviewAnswer; names: Map<string, string | null> }) {
  return (
    <>
      <ul className={styles.items}>
        {answer.items.map((i, n) => (
          <li key={n}>
            <div>
              <Link href={i.hypothesisId ? `/hypotheses/${i.hypothesisId}` : `/stocks/${i.code}`}>
                {stockLabel(names.get(i.code) ?? null, i.code)}
              </Link>
              <span className={styles.state} data-state={i.state}>
                {STATE_LABELS[i.state]}
              </span>
              <strong>{ACTION_LABELS[i.action]}</strong>
            </div>
            {i.reason ? <p>{i.reason}</p> : null}
            {i.nextCheck ? <p className={styles.next}>次に確かめること: {i.nextCheck}</p> : null}
          </li>
        ))}
      </ul>
      {answer.lessons.length > 0 ? (
        <>
          <h4>学んだこと</h4>
          <ul>
            {answer.lessons.map((l, n) => (
              <li key={n}>{l}</li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}
