import type { SupabaseClient } from "@supabase/supabase-js";
import { PLAN_DEFAULTS } from "@/lib/plan/calc";
import type { MergedHolding } from "./sbi-csv";

/** 確認の表の 1 行の状態。new: 取り込める、holding: 保有中で飛ばす、unknown: stocks に無く飛ばす */
export type ImportRowState = "new" | "holding" | "unknown";

export type ImportRow = MergedHolding & {
  /** 取得単価 × (1 − 損切り率) */
  stopLoss: number;
  state: ImportRowState;
  /** stocks にある銘柄コード（J-Quants は 5 桁。無ければ null） */
  stockCode: string | null;
};

export type ImportPreview = {
  rows: ImportRow[];
  /** 保存後の保有銘柄数 */
  total: number;
  /** 同時保有の上限を超えるか */
  overLimit: boolean;
};

export const OVER_LIMIT_MESSAGE = `同時保有の上限（${PLAN_DEFAULTS.maxPositions} 銘柄）を超えます`;

/** 4 桁の証券コードは、J-Quants の 5 桁（末尾 0）でも探す。 */
function candidates(code: string): string[] {
  return code.length === 4 ? [code, `${code}0`] : [code];
}

/** 入力（手入力やフォームの値）を検証して保有にする。 */
export function toHolding(input: {
  code: unknown;
  name?: unknown;
  shares: unknown;
  price: unknown;
}): { ok: true; value: MergedHolding } | { ok: false; error: string } {
  const code = typeof input.code === "string" ? input.code.trim() : "";
  if (!/^[0-9A-Za-z]{4,5}$/.test(code)) return { ok: false, error: "銘柄コードが正しくありません" };
  const shares = Number(String(input.shares ?? "").replace(/,/g, ""));
  if (!Number.isFinite(shares) || shares <= 0) {
    return { ok: false, error: `${code} の株数は 0 より大きい数で入力してください` };
  }
  const price = Number(String(input.price ?? "").replace(/,/g, ""));
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, error: `${code} の取得単価は 0 より大きい数で入力してください` };
  }
  const name = typeof input.name === "string" ? input.name : "";
  return { ok: true, value: { code, name, shares, acquisitionPrice: price } };
}

/** 確認の表を作る。stocks と、すでに保有中の計画を読み、行ごとの状態と上限を判定する。 */
export async function buildPreview(
  supabase: SupabaseClient,
  holdings: MergedHolding[],
): Promise<ImportPreview> {
  const codes = [...new Set(holdings.flatMap((h) => candidates(h.code)))];
  const stocksRes = await supabase.from("stocks").select("code, name").in("code", codes);
  if (stocksRes.error) throw new Error(`銘柄を読めませんでした: ${stocksRes.error.message}`);
  const stocks = new Map(
    ((stocksRes.data ?? []) as { code: string; name: string }[]).map((s) => [s.code, s.name]),
  );

  const plansRes = await supabase.from("plans").select("code").eq("status", "holding");
  if (plansRes.error) throw new Error(`保有を読めませんでした: ${plansRes.error.message}`);
  const holding = new Set(((plansRes.data ?? []) as { code: string }[]).map((p) => p.code));

  const rows: ImportRow[] = holdings.map((h) => {
    const stockCode = candidates(h.code).find((c) => stocks.has(c)) ?? null;
    const state: ImportRowState =
      stockCode === null ? "unknown" : holding.has(stockCode) ? "holding" : "new";
    return {
      ...h,
      name: h.name || (stockCode ? (stocks.get(stockCode) ?? "") : ""),
      stopLoss: h.acquisitionPrice * (1 - PLAN_DEFAULTS.stopLossPct),
      state,
      stockCode,
    };
  });
  const newCodes = new Set(rows.filter((r) => r.state === "new").map((r) => r.stockCode));
  const total = holding.size + newCodes.size;
  return { rows, total, overLimit: total > PLAN_DEFAULTS.maxPositions };
}

export type SaveImportResult =
  | { ok: true; saved: number; skipped: ImportRow[] }
  | { ok: false; error: string };

/** 取り込める行ごとに hypotheses（既存保有）と plans（holding）を作る。 */
export async function saveImport(
  supabase: SupabaseClient,
  holdings: MergedHolding[],
): Promise<SaveImportResult> {
  const preview = await buildPreview(supabase, holdings);
  if (preview.overLimit) return { ok: false, error: OVER_LIMIT_MESSAGE };

  const failure = {
    ok: false,
    error: "保存できませんでした。時間をおいてもう一度試してください",
  } as const;
  let saved = 0;
  const done = new Set<string>();
  for (const row of preview.rows) {
    if (row.state !== "new" || row.stockCode === null || done.has(row.stockCode)) continue;
    const h = await supabase
      .from("hypotheses")
      .insert({ code: row.stockCode, body: "既存保有", status: "open" })
      .select("id")
      .single();
    if (h.error || !h.data) return failure;
    const p = await supabase.from("plans").insert({
      hypothesis_id: (h.data as { id: string }).id,
      code: row.stockCode,
      entry_price: row.acquisitionPrice,
      stop_loss_pct: PLAN_DEFAULTS.stopLossPct * 100,
      budget_jpy: row.acquisitionPrice * row.shares,
      status: "holding",
    });
    if (p.error) return failure;
    done.add(row.stockCode);
    saved++;
  }
  return { ok: true, saved, skipped: preview.rows.filter((r) => r.state !== "new") };
}
