import type { SupabaseClient } from "@supabase/supabase-js";

export type PriceChange = { start: number; now: number; rate: number };

/** 仮説を立てた日の終値（休みの日なら直前の営業日）と、最新の終値を比べる。どちらかが無ければ null。 */
export async function loadPriceChange(
  supabase: SupabaseClient,
  code: string,
  createdDate: string,
): Promise<PriceChange | null> {
  const latest = (until?: string) => {
    const q = supabase.from("adjusted_prices").select("close").eq("code", code).gt("close", 0);
    return (until ? q.lte("trade_date", until) : q).order("trade_date", { ascending: false }).limit(1);
  };
  const [a, b] = await Promise.all([latest(createdDate), latest()]);
  const error = a.error ?? b.error;
  if (error) throw new Error(`株価を読めませんでした: ${error.message}`);
  const start = Number(a.data?.[0]?.close);
  const now = Number(b.data?.[0]?.close);
  return start > 0 && now > 0 ? { start, now, rate: now / start - 1 } : null;
}
