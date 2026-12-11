import Link from "next/link";
import { formatScore } from "@/lib/candidates/format";
import { parseStrategy, STRATEGIES, STRATEGY_LABELS } from "@/lib/candidates/load";
import { createClient } from "@/lib/supabase/server";
import { loadConditionVersions, loadPreviewData } from "@/lib/tuning/data";
import { findVersion, formatDateTime, parseVersion } from "@/lib/tuning/format";
import { previewChange } from "@/lib/tuning/preview";
import { ActivateButton, TuningForm } from "./tuning-form";

/** チューニング画面。戦略ごとの版の一覧と、選んだ版の条件のプレビュー。 */
export default async function TuningPage({
  searchParams,
}: {
  searchParams: Promise<{ strategy?: string | string[]; version?: string | string[]; edit?: string | string[] }>;
}) {
  const sp = await searchParams;
  const strategy = parseStrategy(sp.strategy);
  const supabase = await createClient();
  const versions = await loadConditionVersions(supabase, strategy);
  const selected = findVersion(versions, parseVersion(sp.version));
  const active = versions.find((v) => v.isActive) ?? null;

  let preview: ReturnType<typeof previewChange> | null = null;
  let metricDate: string | null = null;
  if (selected && active) {
    const data = await loadPreviewData(supabase, selected.params);
    metricDate = data.metricDate;
    preview = previewChange(strategy, data.rows, selected.params, active.params);
  }

  return (
    <main>
      <h1>チューニング</h1>
      <nav aria-label="戦略">
        {STRATEGIES.map((s) => (
          <Link
            key={s}
            href={`/tuning?strategy=${s}`}
            aria-current={s === strategy ? "page" : undefined}
            style={{ marginRight: "1rem", fontWeight: s === strategy ? "bold" : "normal" }}
          >
            {STRATEGY_LABELS[s]}
          </Link>
        ))}
      </nav>
      {versions.length === 0 ? (
        <p>まだ条件の版がありません</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>版</th>
              <th>有効</th>
              <th>メモ</th>
              <th>作成日時</th>
              <th>プレビュー</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id}>
                <td>v{v.version}</td>
                <td>{v.isActive ? "有効" : "-"}</td>
                <td>{v.note ?? "-"}</td>
                <td>{formatDateTime(v.createdAt)}</td>
                <td>
                  <Link
                    href={`/tuning?strategy=${strategy}&version=${v.version}`}
                    aria-current={selected?.version === v.version ? "page" : undefined}
                  >
                    見る
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {selected && (
        <>
          {!selected.isActive && <ActivateButton strategy={strategy} id={selected.id} />}
          {sp.edit === "1" ? (
            <TuningForm
              key={selected.id}
              strategy={strategy}
              baseId={selected.id}
              baseVersion={selected.version}
              params={selected.params}
            />
          ) : (
            <p>
              <Link href={`/tuning?strategy=${strategy}&version=${selected.version}&edit=1`}>
                複製して編集
              </Link>
            </p>
          )}
        </>
      )}
      {sp.version !== undefined && !selected && <p>指定された版が見つかりません</p>}
      {selected && !active && <p>有効な版がないため、プレビューを出せません</p>}
      {selected && active && preview && (
        <section>
          <h2>
            v{selected.version} のプレビュー（{metricDate ?? "データなし"}）
          </h2>
          <p>該当数: {preview.hitCount}</p>
          <p>
            有効な版（v{active.version}）との入れ替わり: 新しく入る{" "}
            {preview.entered.length > 0 ? preview.entered.join(", ") : "なし"} / 外れる{" "}
            {preview.left.length > 0 ? preview.left.join(", ") : "なし"}
          </p>
          {preview.candidates.length === 0 ? (
            <p>候補はありません</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>順位</th>
                  <th>銘柄コード</th>
                  <th>スコア</th>
                </tr>
              </thead>
              <tbody>
                {preview.candidates.map((c, i) => (
                  <tr key={c.code}>
                    <td>{i + 1}</td>
                    <td>
                      <Link href={`/stocks/${encodeURIComponent(c.code)}`}>{c.code}</Link>
                    </td>
                    <td>{formatScore(c.score)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </main>
  );
}
