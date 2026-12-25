import Link from "next/link";
import { STRATEGIES, STRATEGY_LABELS } from "@/lib/candidates/load";
import { mergeMergedParams } from "@/lib/screening/merged";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, parseVersion } from "@/lib/tuning/format";
import { loadMergedVersions, type MergedVersion } from "@/lib/tuning/merged";
import { MergedActivateButton, MergedForm } from "./merged-form";

/** 版の指定があればその版（無ければ null）。指定が無ければ有効な版、無ければ最新の版。 */
function pick(versions: MergedVersion[], version: number | null): MergedVersion | null {
  if (version !== null) return versions.find((v) => v.version === version) ?? null;
  return versions.find((v) => v.isActive) ?? versions[0] ?? null;
}

/** 合流戦略のチューニング画面。条件の版の一覧と、選んだ版の条件の編集。 */
export default async function MergedTuningPage({
  searchParams,
}: {
  searchParams: Promise<{ version?: string | string[]; edit?: string | string[] }>;
}) {
  const sp = await searchParams;
  const supabase = await createClient();
  const versions = await loadMergedVersions(supabase);
  const selected = pick(versions, parseVersion(sp.version));

  return (
    <main>
      <h1>チューニング（合流）</h1>
      <nav aria-label="戦略">
        {STRATEGIES.map((s) => (
          <Link key={s} href={`/tuning?strategy=${s}`} style={{ marginRight: "1rem" }}>
            {STRATEGY_LABELS[s]}
          </Link>
        ))}
        <Link href="/tuning/merged" aria-current="page" style={{ fontWeight: "bold" }}>
          ▶ 合流
        </Link>
      </nav>
      {versions.length === 0 ? (
        <>
          <p>まだ条件の版がありません。初期値を確かめて保存すると v1 ができます。</p>
          <MergedForm baseId="" baseVersion={null} params={mergeMergedParams(null)} />
        </>
      ) : (
        <table>
          <thead>
            <tr>
              <th>版</th>
              <th>有効</th>
              <th>表示</th>
              <th>メモ</th>
              <th>作成日時</th>
              <th>条件</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id}>
                <td>v{v.version}</td>
                <td>{v.isActive ? "有効" : "-"}</td>
                <td>{selected?.version === v.version ? "表示中" : "-"}</td>
                <td>{v.note ?? "-"}</td>
                <td>{formatDateTime(v.createdAt)}</td>
                <td>
                  <Link
                    href={`/tuning/merged?version=${v.version}`}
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
      {sp.version !== undefined && !selected && <p>指定された版が見つかりません</p>}
      {selected && (
        <>
          {!selected.isActive && <MergedActivateButton id={selected.id} />}
          {sp.edit === "1" ? (
            <MergedForm
              key={selected.id}
              baseId={selected.id}
              baseVersion={selected.version}
              params={selected.params}
            />
          ) : (
            <>
              <p>
                <Link href={`/tuning/merged?version=${selected.version}&edit=1`}>複製して編集</Link>
              </p>
              <h2>v{selected.version} の条件</h2>
              <pre>{JSON.stringify(selected.params, null, 2)}</pre>
            </>
          )}
        </>
      )}
    </main>
  );
}
