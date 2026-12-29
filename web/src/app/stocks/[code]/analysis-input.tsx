"use client";

import { useState } from "react";
import { CopyButton } from "@/app/reviews/review-forms";
import type { HypothesisOption } from "@/lib/analysis/store";
import { FRAMEWORK_LABELS, FRAMEWORKS, type Framework } from "@/lib/analysis/validate";
import { ReportForm } from "./report-form";

/**
 * 視点の選択と「分析用の文章をコピー」、貼り付け欄。
 * 視点は 1 か所で持ち、選ぶと貼り付け欄の視点も同じになる（貼り付け欄で後から変えられる）。
 * prompts が null のとき（文章を作れなかったとき）は、コピーの部分を出さない。
 */
export function AnalysisInput({
  code,
  hypotheses,
  prompts,
  initialFramework,
}: {
  code: string;
  hypotheses: HypothesisOption[];
  prompts: Record<Framework, string> | null;
  initialFramework: Framework;
}) {
  const [framework, setFramework] = useState<Framework>(initialFramework);
  return (
    <>
      {prompts ? (
        <div>
          <p>
            <label>
              視点{" "}
              <select
                aria-label="分析用の文章の視点"
                value={framework}
                onChange={(e) => setFramework(e.target.value as Framework)}
              >
                {FRAMEWORKS.map((f) => (
                  <option key={f} value={f}>
                    {FRAMEWORK_LABELS[f]}
                  </option>
                ))}
              </select>
            </label>{" "}
            <CopyButton key={framework} text={prompts[framework]} />
          </p>
          <details>
            <summary>コピーする文章を見る</summary>
            <pre style={{ whiteSpace: "pre-wrap" }}>{prompts[framework]}</pre>
          </details>
        </div>
      ) : (
        <p>分析用の文章を作れませんでした。画面を読み込み直してください。</p>
      )}
      <ReportForm
        code={code}
        hypotheses={hypotheses}
        framework={framework}
        onFrameworkChange={setFramework}
      />
    </>
  );
}
