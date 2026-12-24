import Link from "next/link";
import { formatScore } from "@/lib/candidates/format";
import type { Strategy } from "@/lib/candidates/load";
import { stockLabel } from "@/lib/stocks/label";
import { createClient } from "@/lib/supabase/server";
import { type ConditionVersion, loadPreviewData } from "@/lib/tuning/data";
import { previewChange } from "@/lib/tuning/preview";

/** 選んだ版のプレビュー。計算が重いので、画面の他の部分を待たせないよう Suspense の中で使う。 */
export async function PreviewSection({
  strategy,
  selected,
  active,
}: {
  strategy: Strategy;
  selected: ConditionVersion;
  active: ConditionVersion;
}) {
  const supabase = await createClient();
  const data = await loadPreviewData(supabase, selected.params);
  const preview = previewChange(strategy, data.rows, selected.params, active.params);

  const label = (code: string) => stockLabel(data.names[code], code);

  return (
    <section>
      <h2>
        v{selected.version} のプレビュー（{data.metricDate ?? "データなし"}）
      </h2>
      <p>該当数: {preview.hitCount}</p>
      <p>
        有効な版（v{active.version}）との入れ替わり: 新しく入る{" "}
        {preview.entered.length > 0 ? preview.entered.map(label).join(", ") : "なし"} / 外れる{" "}
        {preview.left.length > 0 ? preview.left.map(label).join(", ") : "なし"}
      </p>
      {preview.candidates.length === 0 ? (
        <p>候補はありません</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>順位</th>
              <th>銘柄</th>
              <th>スコア</th>
            </tr>
          </thead>
          <tbody>
            {preview.candidates.map((c, i) => (
              <tr key={c.code}>
                <td>{i + 1}</td>
                <td>
                  <Link href={`/stocks/${encodeURIComponent(c.code)}`}>{label(c.code)}</Link>
                </td>
                <td>{formatScore(c.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
