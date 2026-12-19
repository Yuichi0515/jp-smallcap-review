import type { SupabaseClient } from "@supabase/supabase-js";

/** 大株主の 1 行（表示用）。 */
export type ShareholderView = {
  rank: string;
  name: string;
  shares: string;
  ratio: string;
  isOfficer: boolean;
  officerTitle: string | null;
};

/** 大株主の一覧（いちばん新しい as_of の行だけ）。 */
export type ShareholdersView = {
  asOf: string;
  rows: ShareholderView[];
};

/** 大量保有報告の 1 行（表示用）。 */
export type LargeHoldingView = {
  docId: string;
  filedDate: string;
  filerName: string;
  ratio: string;
  ratioPrev: string;
  purpose: string;
  isActivist: boolean;
};

const MAX_HOLDINGS = 10;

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

function str(v: unknown): string {
  return typeof v === "string" && v !== "" ? v : "-";
}

/** UTC の時刻文字列を日本時間の日付（YYYY-MM-DD）にする。解釈できなければ "-"。 */
export function toJstDate(v: unknown): string {
  if (typeof v !== "string") return "-";
  const t = Date.parse(v);
  if (Number.isNaN(t)) return "-";
  return new Date(t + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 行の中でいちばん新しい as_of だけを残し、rank の昇順（null は最後）に並べる。無ければ null。 */
export function buildShareholdersView(rows: Row[]): ShareholdersView | null {
  const dated = rows.filter((r) => typeof r.as_of === "string");
  if (dated.length === 0) return null;
  const latest = dated.reduce((a, r) => (String(r.as_of) > a ? String(r.as_of) : a), "");
  const picked = dated
    .filter((r) => r.as_of === latest)
    .map((r, i) => ({ r, i, rank: num(r.rank) }))
    .sort((a, b) => {
      if (a.rank === null && b.rank === null) return a.i - b.i;
      if (a.rank === null) return 1;
      if (b.rank === null) return -1;
      return a.rank - b.rank || a.i - b.i;
    });
  return {
    asOf: latest,
    rows: picked.map(({ r, rank }) => {
      const shares = num(r.shares);
      return {
        rank: rank === null ? "-" : String(rank),
        name: str(r.holder_name),
        shares: shares === null ? "-" : `${shares.toLocaleString("ja-JP")} 株`,
        ratio: pct(r.ratio),
        isOfficer: r.is_officer === true,
        officerTitle:
          typeof r.officer_title === "string" && r.officer_title !== "" ? r.officer_title : null,
      };
    }),
  };
}

/** filed_at の新しい順に最大 10 件を表示用に整える。 */
export function buildLargeHoldingViews(rows: Row[]): LargeHoldingView[] {
  return rows
    .map((r, i) => ({
      r,
      i,
      t: typeof r.filed_at === "string" ? Date.parse(r.filed_at) : Number.NaN,
    }))
    .sort((a, b) => {
      const ta = Number.isNaN(a.t) ? -Infinity : a.t;
      const tb = Number.isNaN(b.t) ? -Infinity : b.t;
      return tb - ta || a.i - b.i;
    })
    .slice(0, MAX_HOLDINGS)
    .map(({ r }) => ({
      docId: String(r.doc_id),
      filedDate: toJstDate(r.filed_at),
      filerName: str(r.filer_name),
      ratio: pct(r.ratio),
      ratioPrev: pct(r.ratio_prev),
      purpose: str(r.purpose),
      isActivist: r.is_activist === true,
    }));
}

/** 銘柄の大株主を読む。無いときや失敗したときは null。 */
export async function loadShareholders(
  supabase: SupabaseClient,
  code: string,
): Promise<ShareholdersView | null> {
  const { data, error } = await supabase
    .from("shareholders")
    .select("*")
    .eq("code", code)
    .order("as_of", { ascending: false });
  if (error || !data) return null;
  return buildShareholdersView(data as Row[]);
}

/** 銘柄の大量保有報告を新しい順に最大 10 件読む。失敗したときは空。 */
export async function loadLargeHoldings(
  supabase: SupabaseClient,
  code: string,
): Promise<LargeHoldingView[]> {
  const { data, error } = await supabase
    .from("large_holdings")
    .select("*")
    .eq("code", code)
    .order("filed_at", { ascending: false })
    .limit(MAX_HOLDINGS);
  if (error || !data) return [];
  return buildLargeHoldingViews(data as Row[]);
}
