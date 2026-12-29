import { FRAMEWORK_LABELS, type Framework, VERDICT_LABELS } from "@/lib/analysis/validate";
import type { HypothesisOption, ReportRow } from "@/lib/analysis/store";
import Link from "next/link";
import { AnalysisInput } from "./analysis-input";

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
}

/** 銘柄詳細の「AI 分析レポート」の節。貼り戻しのフォームと、過去のレポート。 */
export function AnalysisReports({
  code,
  reports,
  hypotheses,
  prompts,
  initialFramework,
}: {
  code: string;
  reports: ReportRow[];
  hypotheses: HypothesisOption[];
  prompts: Record<Framework, string> | null;
  initialFramework: Framework;
}) {
  return (
    <section id="analysis">
      <h2>AI 分析レポート</h2>
      <p>claude.ai で分析した結果を貼り付けて保存します。</p>
      <AnalysisInput
        code={code}
        hypotheses={hypotheses}
        prompts={prompts}
        initialFramework={initialFramework}
      />

      <h3>過去のレポート（{reports.length} 件）</h3>
      {reports.length === 0 ? (
        <p>まだありません</p>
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
