import type { SupabaseClient } from "@supabase/supabase-js";
import { HYPOTHESIS_STATUSES, type HypothesisStatus } from "@/lib/hypotheses/load";
import { monthRange, type MonthlySummaryInput, type Strategy, type Verdict } from "./summary";

/** 候補日から数えて何営業日後の終値を使うか。 */
export const HORIZON_DAYS = 20;

const PAGE = 1000;

function fail(what: string, message: string): never {
  throw new Error(`${what}を読めませんでした: ${message}`);
}

type Price = { code: string; trade_date: string; close: number | string | null };

/** 営業日の昇順に並んだ終値から、候補日の終値と 20 営業日後の終値を引く。 */
export function pickCloses(
  dates: { date: string; close: number | null }[],
  runDate: string,
): { closeAtRun: number | null; closeAfter20: number | null } {
  const atRun = dates.find((d) => d.date === runDate);
  const after = dates.filter((d) => d.date > runDate);
  return {
    closeAtRun: atRun?.close ?? null,
    closeAfter20: after.length >= HORIZON_DAYS ? (after[HORIZON_DAYS - 1].close ?? null) : null,
  };
}

/** 月次の集計に使う入力を読む。読むだけで書かない（RLS で自分の分だけ返る）。 */
export async function loadMonthlySummaryInput(
  supabase: SupabaseClient,
  month: string,
): Promise<MonthlySummaryInput> {
  const { start, end } = monthRange(month);

  const loadCandidatesWithCloses = async () => {
    const cand = await supabase
      .from("candidates")
      .select("run_date, code, strategy, condition_id")
      .gte("run_date", start)
      .lte("run_date", end)
      .order("run_date", { ascending: true });
    if (cand.error) fail("候補", cand.error.message);
    const candRows = (cand.data ?? []) as unknown as {
      run_date: string;
      code: string;
      strategy: Strategy;
      condition_id: string | null;
    }[];

    // 終値は候補の銘柄だけ、月の初日以降を営業日順に読む（1000 件ずつ）。
    const codes = [...new Set(candRows.map((c) => c.code))];
    const byCode = new Map<string, { date: string; close: number | null }[]>();
    if (codes.length > 0) {
      for (let from = 0; ; from += PAGE) {
        const res = await supabase
          .from("adjusted_prices")
          .select("code, trade_date, close")
          .in("code", codes)
          .gte("trade_date", start)
          .order("code", { ascending: true })
          .order("trade_date", { ascending: true })
          .range(from, from + PAGE - 1);
        if (res.error) fail("終値", res.error.message);
        const rows = (res.data ?? []) as unknown as Price[];
        for (const r of rows) {
          const list = byCode.get(r.code) ?? [];
          list.push({ date: r.trade_date, close: r.close === null ? null : Number(r.close) });
          byCode.set(r.code, list);
        }
        if (rows.length < PAGE) break;
      }
    }
    return { candRows, byCode };
  };

  const [{ candRows, byCode }, fc, hyp, cond] = await Promise.all([
    loadCandidatesWithCloses(),
    supabase.from("forecasts").select("verdict").gte("due_date", start).lte("due_date", end),
    supabase.from("hypotheses").select("status"),
    supabase.from("screening_conditions").select("id, strategy, version, params, is_active"),
  ]);
  if (fc.error) fail("見通し", fc.error.message);
  if (hyp.error) fail("仮説", hyp.error.message);
  if (cond.error) fail("条件", cond.error.message);

  const hypothesisCounts = Object.fromEntries(HYPOTHESIS_STATUSES.map((s) => [s, 0])) as Record<
    HypothesisStatus,
    number
  >;
  for (const h of (hyp.data ?? []) as unknown as { status: HypothesisStatus }[]) {
    if (h.status in hypothesisCounts) hypothesisCounts[h.status] += 1;
  }

  return {
    month,
    candidates: candRows.map((c) => ({
      runDate: c.run_date,
      code: c.code,
      strategy: c.strategy,
      conditionId: c.condition_id,
      ...pickCloses(byCode.get(c.code) ?? [], c.run_date),
    })),
    verdicts: ((fc.data ?? []) as unknown as { verdict: Verdict | null }[]).map((f) => f.verdict),
    hypothesisCounts,
    conditions: (
      (cond.data ?? []) as unknown as {
        id: string;
        strategy: Strategy;
        version: number;
        params: unknown;
        is_active: boolean;
      }[]
    ).map((c) => ({
      id: c.id,
      strategy: c.strategy,
      version: c.version,
      params: c.params,
      isActive: c.is_active,
    })),
  };
}
