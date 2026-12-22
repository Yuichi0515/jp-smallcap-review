import type { ConditionVersion } from "./data";

/** 作成日時（ISO 文字列）を日本時間の「YYYY-MM-DD HH:mm」にする。読めなければ "-"。 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000).toISOString();
  return `${jst.slice(0, 10)} ${jst.slice(11, 16)}`;
}

/** URL の version を正の整数として読む。不正・未指定は null。 */
export function parseVersion(value: string | string[] | undefined): number | null {
  if (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

/** 版の一覧から、URL で選ばれた版を探す。無ければ null。 */
export function findVersion(
  versions: readonly ConditionVersion[],
  version: number | null,
): ConditionVersion | null {
  if (version === null) return null;
  return versions.find((v) => v.version === version) ?? null;
}

/**
 * 画面で選ぶ版を決める。version の指定があればその版（無ければ null）。
 * 指定が無いときは有効な版、無ければ最新の版、版が 1 つも無ければ null。
 */
export function pickVersion(
  versions: readonly ConditionVersion[],
  version: number | null,
): ConditionVersion | null {
  if (version !== null) return findVersion(versions, version);
  const active = versions.find((x) => x.isActive);
  if (active) return active;
  return versions.reduce<ConditionVersion | null>(
    (best, x) => (best === null || x.version > best.version ? x : best),
    null,
  );
}
