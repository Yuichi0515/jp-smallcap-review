import type { SupabaseClient } from "@supabase/supabase-js";
import { formatYen } from "@/lib/candidates/format";
import { asOfDate } from "./load";

/** 画面に出す文字列にそろえた EDINET の指標。 */
export type EdinetView = {
  metricDate: string;
  ncRealistic: string;
  ncRatioRealistic: string;
  /** ネットキャッシュに使った決算の期末日（YYYY-MM-DD）。無ければ null */
  netCashAsOf: string | null;
  adjustedPer: string;
  kiyoharaLevel: string;
  inventoryRatio: string;
  ownerRatio: string;
  flags: string[];
  balanceDocId: string;
  holdersDocId: string;
};

const KIYOHARA_LABELS: Record<string, string> = {
  realistic_0_5x: "現実的な 0.5 倍超え",
};

const FLAG_LABELS: Record<string, string> = {
  inventory_heavy: "棚卸資産が多い",
};

type Row = Record<string, unknown>;

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function pct(v: unknown): string {
  const n = num(v);
  return n === null ? "-" : `${(n * 100).toFixed(2)}%`;
}

function text(v: unknown): string {
  return typeof v === "string" && v !== "" ? v : "-";
}

/** 行を表示用に整える。行が無ければ null。 */
export function buildEdinetView(row: Row | undefined): EdinetView | null {
  if (!row) return null;
  const level = typeof row.kiyohara_level === "string" ? row.kiyohara_level : null;
  const per = num(row.adjusted_per);
  const flags = Array.isArray(row.edinet_flags)
    ? row.edinet_flags.map((f) => {
        const s = typeof f === "string" ? f : JSON.stringify(f);
        return FLAG_LABELS[s] ?? s;
      })
    : [];
  return {
    metricDate: String(row.metric_date),
    ncRealistic: formatYen(num(row.nc_realistic)),
    ncRatioRealistic: pct(row.nc_ratio_realistic),
    netCashAsOf: asOfDate(row.net_cash_as_of),
    adjustedPer: per === null ? "-" : per.toFixed(2),
    kiyoharaLevel: level === null ? "-" : (KIYOHARA_LABELS[level] ?? level),
    inventoryRatio: pct(row.inventory_ratio),
    ownerRatio: pct(row.owner_ratio),
    flags,
    balanceDocId: text(row.balance_doc_id),
    holdersDocId: text(row.holders_doc_id),
  };
}

/** 銘柄のいちばん新しい日の EDINET 指標を読む。無いときや失敗したときは null。 */
export async function loadEdinetMetrics(
  supabase: SupabaseClient,
  code: string,
): Promise<EdinetView | null> {
  const { data, error } = await supabase
    .from("metrics_edinet_daily")
    .select("*")
    .eq("code", code)
    .order("metric_date", { ascending: false })
    .limit(1);
  if (error || !data) return null;
  return buildEdinetView((data as Row[])[0]);
}
