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

const MERGED_METRIC: Record<string, string> = {
  cash_adjusted_per: "現金を除いた PER",
  future_score: "将来性",
  growth_rate: "売上成長",
  op_growth: "営業利益成長",
  net_cash_ratio: "ネットキャッシュ比率",
};

const MERGED_PENALTY: Record<string, string> = {
  net_cash_ratio: "ネットキャッシュ比率が下限未満",
  growth_rate: "売上成長が下限未満",
  op_growth: "営業利益成長が下限未満",
  per: "PER が出せない",
  burning_cash: "現金が減っている",
  op_loss_streak: "営業赤字が続いている",
  overheated: "市場が過熱",
};

const MERGED_FUTURE: Record<string, string> = {
  listed_years: "上場 5 年以内",
  founder_active: "創業社長",
  owner_ratio: "オーナーの持ち株が多い",
  uptrend: "上昇トレンド",
  average_age: "平均年齢が若い",
};

/** 点数。小数 1 桁まで、マイナスは「−」。 */
function signedPoints(points: number): string {
  const t = trim(Math.abs(points));
  return points < 0 && t !== "0" ? `−${t}点` : `${t}点`;
}

/** 清原流と遠藤流だけが使う指標の名前 */
const OTHER_METRIC: Record<string, string> = { pbr: "PBR", psr: "PSR", dividend_yield: "配当利回り" };

/** 候補の画面に出す選定理由を、選んだ理由と減点に分ける。どの戦略の形でもよい。 */
export function splitReasons(reasons: unknown): { plus: string; minus: string } {
  const plus: string[] = [];
  const minus: string[] = [];
  for (const r of Array.isArray(reasons) ? reasons : []) {
    if (typeof r !== "object" || r === null) continue;
    const { kind, metric, points, result } = r as Record<string, unknown>;
    if (typeof metric !== "string") continue;
    const text = (label: string) => (typeof points === "number" ? `${label} ${signedPoints(points)}` : label);
    if (kind === "future") {
      if (result === "当てはまる") plus.push(MERGED_FUTURE[metric] ?? metric);
    } else if (kind === "penalty") {
      minus.push(text(MERGED_PENALTY[metric] ?? metric));
    } else {
      plus.push(text(MERGED_METRIC[metric] ?? OTHER_METRIC[metric] ?? metric));
    }
  }
  return { plus: plus.join("、"), minus: minus.join("、") };
}

/**
 * 合流戦略の選定理由を日本語 1 行にする。
 * 例: 「現金を除いた PER 27.5点、将来性 21点、売上成長が下限未満 −10点／将来性: 上場 5 年以内、創業社長」。
 * future は「当てはまる」ものだけを点数なしで並べる。形が違う要素は読み飛ばす。
 */
export function formatMergedReasons(reasons: unknown): string {
  if (!Array.isArray(reasons)) return "";
  const scored: string[] = [];
  const future: string[] = [];
  for (const r of reasons) {
    if (typeof r !== "object" || r === null) continue;
    const { kind, metric, points, result } = r as Record<string, unknown>;
    if (typeof metric !== "string") continue;
    if (kind === "future") {
      if (result === "当てはまる") future.push(MERGED_FUTURE[metric] ?? metric);
    } else if (kind === "metric" || kind === "penalty") {
      const names = kind === "metric" ? MERGED_METRIC : MERGED_PENALTY;
      const label = names[metric] ?? metric;
      scored.push(typeof points === "number" ? `${label} ${signedPoints(points)}` : label);
    }
  }
  const main = scored.join("、");
  return future.length ? `${main}／将来性: ${future.join("、")}` : main;
}
