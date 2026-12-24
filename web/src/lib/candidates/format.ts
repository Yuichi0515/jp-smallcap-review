/** 金額（円）を億円・万円で読みやすく表示する。null や数値でないときは「-」。 */
export function formatYen(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1e8) return `${sign}${trim(abs / 1e8)}億円`;
  if (abs >= 1e4) return `${sign}${trim(abs / 1e4)}万円`;
  return `${sign}${Math.round(abs)}円`;
}

/** 小数 1 桁まで。末尾の .0 は消す。 */
function trim(n: number): string {
  return n.toFixed(1).replace(/\.0$/, "");
}

/** スコアの表示。null は「-」。 */
export function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  return trim(value);
}

/** 選定理由（{metric, value, points} の配列）を 1 行の文字列にする。形が違う要素は読み飛ばす。 */
export function formatReasons(reasons: unknown): string {
  if (!Array.isArray(reasons)) return "";
  return reasons
    .flatMap((r) => {
      if (typeof r !== "object" || r === null) return [];
      const { metric, points } = r as { metric?: unknown; points?: unknown };
      if (typeof metric !== "string") return [];
      return [typeof points === "number" ? `${metric}（${points}点）` : metric];
    })
    .join("、");
}

/** 会社名があれば会社名、無ければ（null、空、空白だけ）コードを返す。 */
export function stockLabel(code: string, name: string | null | undefined): string {
  const n = name?.trim();
  return n ? n : code;
}
