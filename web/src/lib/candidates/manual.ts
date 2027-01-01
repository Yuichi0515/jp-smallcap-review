// 自分で候補に足した会社（manual_candidates）の検索、追加、一覧、外す。
import type { SupabaseClient } from "@supabase/supabase-js";
import { type Verdict, VERDICT_LABELS } from "../analysis/validate";
import { toJstDate } from "../stocks/holders";

export type Company = { code: string; name: string | null; market: string | null };

export type ManualCompany = Company & {
  marketCap: number | null;
  temperature: string | null;
  /** 最後の分析の日（日本時間）と結論。まだなら null */
  lastReport: { date: string; verdict: string } | null;
};

type Row = Record<string, unknown>;
type Result = { ok: true } | { ok: false; error: string };

export const QUERY_MAX_LENGTH = 50;
const SAVE_ERROR = "保存できませんでした。時間をおいてもう一度試してください";
const DUPLICATE = "23505";

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** 証券コードか会社名で会社を探す。最大 10 件。 */
export async function searchCompanies(supabase: SupabaseClient, query: string): Promise<Company[]> {
  const q = query.trim().slice(0, QUERY_MAX_LENGTH);
  if (!q) return [];
  const { data, error } = await supabase.rpc("search_companies", { q });
  if (error) throw new Error(`会社を探せませんでした: ${error.message}`);
  return ((data ?? []) as Row[]).map((r) => ({ code: String(r.code), name: str(r.name), market: str(r.market) }));
}

/** 会社を足す。user_id は DB の既定値（auth.uid()）が入る。もう足してあれば、そのまま成功にする。 */
export async function addCompany(supabase: SupabaseClient, code: string): Promise<Result> {
  const { error } = await supabase.from("manual_candidates").insert({ code });
  return !error || error.code === DUPLICATE ? { ok: true } : { ok: false, error: SAVE_ERROR };
}

/** 足した会社を一覧から外す。分析や仮説は残る。 */
export async function removeCompany(supabase: SupabaseClient, code: string): Promise<Result> {
  const { error } = await supabase.from("manual_candidates").delete().eq("code", code);
  return error ? { ok: false, error: SAVE_ERROR } : { ok: true };
}

/** 足した会社を新しい順に、最新の指標と最後の分析をつけて読む。 */
export async function loadManualCompanies(supabase: SupabaseClient): Promise<ManualCompany[]> {
  const res = await supabase
    .from("manual_candidates")
    .select("code, created_at, stocks(name, market)")
    .order("created_at", { ascending: false });
  if (res.error) throw new Error(`足した会社を読めませんでした: ${res.error.message}`);
  const first = async (table: string, cols: string, by: string, code: string): Promise<Row | undefined> => {
    const r = await supabase.from(table).select(cols).eq("code", code).order(by, { ascending: false }).limit(1);
    if (r.error) throw new Error(`足した会社の情報を読めませんでした: ${r.error.message}`);
    return (r.data as unknown as Row[] | null)?.[0];
  };
  return Promise.all(
    ((res.data ?? []) as Row[]).map(async (r) => {
      const code = String(r.code);
      const stock = (Array.isArray(r.stocks) ? r.stocks[0] : r.stocks) as Row | null | undefined;
      const [metric, report] = await Promise.all([
        first("metrics_daily", "market_cap, temperature", "metric_date", code),
        first("analysis_reports", "verdict, created_at", "created_at", code),
      ]);
      const cap = metric?.market_cap;
      return {
        code,
        name: str(stock?.name),
        market: str(stock?.market),
        marketCap: cap === null || cap === undefined ? null : Number(cap),
        temperature: str(metric?.temperature),
        lastReport: report
          ? {
              date: toJstDate(report.created_at),
              verdict: VERDICT_LABELS[report.verdict as Verdict] ?? String(report.verdict),
            }
          : null,
      };
    }),
  );
}
