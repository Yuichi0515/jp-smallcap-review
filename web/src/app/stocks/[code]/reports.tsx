import { FRAMEWORK_LABELS, VERDICT_LABELS } from "@/lib/analysis/validate";
import type { ReportRow } from "@/lib/analysis/store";
import { parseHypothesisDraft } from "@/lib/hypotheses/conditions";
import Link from "next/link";

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
}

/** これまでに保存した分析。いちばん新しいものだけ開いておく。 */
export function PastReports({ code, reports }: { code: string; reports: ReportRow[] }) {
  return (
    <section>
      <h2>これまでの分析{reports.length > 0 ? ` ${reports.length} 件` : ""}</h2>
      {reports.length === 0 ? (
        <p>まだありません。分析を保存すると、ここに結論が出ます。</p>
      ) : (
        reports.map((r, i) => (
          <details key={r.id} open={i === 0}>
            <summary>
              {fmtDate(r.createdAt)} ・ {FRAMEWORK_LABELS[r.framework] ?? r.framework} ・ 結論:{" "}
              <strong>{VERDICT_LABELS[r.verdict] ?? r.verdict}</strong>
            </summary>
            {r.hypothesisId ? (
              <p>
                <Link href={`/hypotheses/${r.hypothesisId}`}>ひも付けた仮説を開く</Link>
              </p>
            ) : r.verdict === "buy_now" && parseHypothesisDraft(r.body) ? (
              <p>
                <Link href={`/hypotheses/new?code=${encodeURIComponent(code)}&report=${r.id}`}>
                  この分析の仮説を確認する
                </Link>
              </p>
            ) : null}
            <div style={{ whiteSpace: "pre-wrap" }}>{r.body}</div>
            {r.sources.length > 0 ? (
              <>
                <p>参照元</p>
                <ul>
                  {r.sources.map((s) => (
                    <li key={s}>
                      <a href={s} target="_blank" rel="noopener noreferrer">
                        {s}
                      </a>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </details>
        ))
      )}
    </section>
  );
}
