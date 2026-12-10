import Link from "next/link";
import { parseStrategy, STRATEGIES, STRATEGY_LABELS } from "@/lib/candidates/load";
import { mergeParams } from "@/lib/screening/rules";
import { createClient } from "@/lib/supabase/server";
import { listVersions } from "@/lib/tuning/data";
import { activateAction } from "./actions";
import { TuningForm } from "./tuning-form";

/** 条件チューニングの画面。版の一覧、複製して編集、プレビュー、保存、有効化。 */
export default async function TuningPage({
  searchParams,
}: {
  searchParams: Promise<{ strategy?: string | string[]; edit?: string | string[] }>;
}) {
  const sp = await searchParams;
  const strategy = parseStrategy(sp.strategy);
  const supabase = await createClient();
  const versions = await listVersions(supabase, strategy);
  const editing = versions.find((v) => v.id === sp.edit);

  return (
    <main>
      <h1>条件チューニング</h1>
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
        <p>まだ条件の版がありません（日次バッチが最初の版を作ります）</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>版</th>
              <th>有効</th>
              <th>メモ</th>
              <th>作成日時</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id}>
                <td>{v.version}</td>
                <td>{v.isActive ? "有効" : "-"}</td>
                <td>{v.note ?? "-"}</td>
                <td>{v.createdAt}</td>
                <td>
                  <Link href={`/tuning?strategy=${strategy}&edit=${v.id}`}>複製して編集</Link>{" "}
                  {!v.isActive && (
                    <form action={activateAction} style={{ display: "inline" }}>
                      <input type="hidden" name="strategy" value={strategy} />
                      <input type="hidden" name="id" value={v.id} />
                      <button type="submit">有効にする</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && (
        <TuningForm
          key={editing.id}
          strategy={strategy}
          baseId={editing.id}
          baseVersion={editing.version}
          params={mergeParams(editing.params)}
        />
      )}
    </main>
  );
}
