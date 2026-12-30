"use client";

import { useState } from "react";
import { CopyButton } from "@/app/reviews/review-forms";
import type { HypothesisOption } from "@/lib/analysis/store";
import { FRAMEWORK_LABELS, FRAMEWORKS, type Framework } from "@/lib/analysis/validate";
import { ReportForm } from "./report-form";
import styles from "./stock.module.css";

/**
 * Claude での分析を 3 つの手順で出す。視点は手順 1 で選び、保存する分析の視点にも使う。
 * prompts が null のとき（文章を作れなかったとき）は、コピーのボタンの代わりに文を出す。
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
    <section id="analysis" className={styles.analysis}>
      <h2>Claude で分析する</h2>
      <ol>
        <li>
          <h3>1. 文章をコピーする</h3>
          <label>
            視点{" "}
            <select value={framework} onChange={(e) => setFramework(e.target.value as Framework)}>
              {FRAMEWORKS.map((f) => (
                <option key={f} value={f}>
                  {FRAMEWORK_LABELS[f]}
                </option>
              ))}
            </select>
          </label>
          {prompts ? (
            <>
              <div className={styles.copy}>
                <CopyButton key={framework} text={prompts[framework]} />
              </div>
              <details>
                <summary>コピーする文章を見る</summary>
                <pre style={{ whiteSpace: "pre-wrap" }}>{prompts[framework]}</pre>
              </details>
            </>
          ) : (
            <p>分析用の文章を作れませんでした。画面を読み込み直してください。</p>
          )}
        </li>
        <li>
          <h3>2. Claude に貼って答えをもらう</h3>
          <p>コピーした文章を、新しい会話に貼り付けます。</p>
          <a className={styles.button} href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">
            Claude を開く
          </a>
        </li>
        <li>
          <h3>3. 答えを貼って保存する</h3>
          <ReportForm code={code} hypotheses={hypotheses} framework={framework} />
        </li>
      </ol>
    </section>
  );
}
