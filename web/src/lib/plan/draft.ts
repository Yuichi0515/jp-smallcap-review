// 分析の回答から購入計画の案を読み、確認した計画を保存する。株数と損切りラインは steps.ts で計算する。
import type { SupabaseClient } from "@supabase/supabase-js";
import { readAnalysisJson } from "../analysis/validate";
import { calcPlan } from "./calc";
import { calcSteps, STEP_WHENS, type StepWhen } from "./steps";
import { loadHoldings } from "./store";

export const MAX_STEPS = 5;
const DEFAULT_VALID_DAYS = 14;
const MAX_VALID_DAYS = 90;

export type DraftStep = { when: StepWhen; price: number | null; ratio: number; validDays: number };
export type BuyPlanDraft = {
  confidence: number | null;
  target: number | null;
  stop: number | null;
  maxPrice: number;
  steps: DraftStep[];
};

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Raw) : {});

/** 正の数（数字の文字列も可）。それ以外は null。 */
export function positive(v: unknown): number | null {
  const n = typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** 計画の案を検証する。上限の値段が無い、または正しくない段階が 1 つでもあれば null。 */
export function readBuyPlan(raw: unknown): BuyPlanDraft | null {
  const r = obj(raw);
  const maxPrice = positive(r.maxPrice);
  if (!maxPrice || !Array.isArray(r.steps) || r.steps.length === 0 || r.steps.length > MAX_STEPS) return null;
  const steps: DraftStep[] = [];
  for (const s of r.steps.map(obj)) {
    const when = STEP_WHENS.find((w) => w === s.when);
    const price = when === "price_below" ? positive(s.price) : null;
    const ratio = positive(s.ratio);
    if (!when || !ratio || ratio > 1 || (when === "price_below" && !price)) return null;
    const days = Math.round(positive(s.validDays) ?? DEFAULT_VALID_DAYS);
    steps.push({ when, price, ratio, validDays: Math.min(Math.max(days, 1), MAX_VALID_DAYS) });
  }
  return { confidence: positive(r.confidence), target: positive(r.target), stop: positive(r.stop), maxPrice, steps };
}

/** 分析の回答から計画の案を読む。「今すぐ買う」でない、または計画が読めなければ null。 */
export function parseBuyPlan(body: string): BuyPlanDraft | null {
  const data = readAnalysisJson(body);
  if (data?.verdict !== "buy_now") return null;
  const plan = obj(data.buy_plan);
  return readBuyPlan({
    confidence: data.confidence,
    target: data.target_price,
    stop: data.stop_price,
    maxPrice: plan.max_price,
    steps: Array.isArray(plan.steps) ? plan.steps.map(obj).map((s) => ({ ...s, validDays: s.valid_days })) : null,
  });
}

/** 仮説にひも付く、いちばん新しい分析から計画の案を読む。 */
export async function loadBuyPlanDraft(
  supabase: SupabaseClient,
  hypothesisId: string,
): Promise<BuyPlanDraft | null> {
  const res = await supabase
    .from("analysis_reports")
    .select("body")
    .eq("hypothesis_id", hypothesisId)
    .order("created_at", { ascending: false })
    .limit(1);
  if (res.error) throw new Error(`AI 分析レポートを読めませんでした: ${res.error.message}`);
  const body = ((res.data ?? []) as { body: string }[])[0]?.body;
  return body ? parseBuyPlan(body) : null;
}

/** 最新の終値。日足が無ければ null。 */
export async function loadClose(supabase: SupabaseClient, code: string): Promise<number | null> {
  const res = await supabase
    .from("adjusted_prices")
    .select("close")
    .eq("code", code)
    .order("trade_date", { ascending: false })
    .limit(1);
  if (res.error) throw new Error(`株価を読めませんでした: ${res.error.message}`);
  return positive((res.data as { close: unknown }[] | null)?.[0]?.close);
}

export type PlanStepRow = {
  id: string;
  when_kind: StepWhen;
  price: number;
  qty: number;
  order_kind: "limit" | "market";
  valid_until: string;
};

/** 仮説の今の計画にある、これから買う段階を順に読む。 */
export async function loadPlanSteps(supabase: SupabaseClient, hypothesisId: string): Promise<PlanStepRow[]> {
  const res = await supabase
    .from("plan_steps")
    .select("id, when_kind, price, qty, order_kind, valid_until, plans!inner(hypothesis_id, status)")
    .eq("plans.hypothesis_id", hypothesisId)
    .in("plans.status", ["planned", "holding"])
    .eq("status", "waiting")
    .order("position", { ascending: true });
  if (res.error) throw new Error(`計画の段階を読めませんでした: ${res.error.message}`);
  return ((res.data ?? []) as unknown as PlanStepRow[]).map((s) => ({ ...s, price: Number(s.price) }));
}

const SAVE_ERROR = "保存できませんでした。時間をおいてもう一度試してください";

/** 確認した計画を保存する。株数と損切りラインは、最新の終値と残りの資金で計算し直す。前の計画は取りやめにする。 */
export async function saveBuyPlan(
  supabase: SupabaseClient,
  input: { hypothesisId: string; code: string; draft: unknown; today: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const draft = readBuyPlan(input.draft);
  if (!draft) return { ok: false, error: "計画の値が正しくありません。値段と割合を確かめてください" };
  const [holdings, close] = await Promise.all([loadHoldings(supabase), loadClose(supabase, input.code)]);
  if (!close) return { ok: false, error: "最新の株価がありません" };
  const { budget } = calcPlan({ entry: close, holdings, avgVol: null, target: null });
  const plan = calcSteps({ ...draft, budget, close });
  if (plan.avgPrice === null || plan.stopPrice === null) {
    return { ok: false, error: "今の資金と値段では、買える段階がありません" };
  }
  const old = await supabase
    .from("plans")
    .select("id")
    .eq("hypothesis_id", input.hypothesisId)
    .eq("status", "planned");
  if (old.error) return { ok: false, error: SAVE_ERROR };

  const res = await supabase
    .from("plans")
    .insert({
      hypothesis_id: input.hypothesisId,
      code: input.code,
      entry_price: plan.avgPrice,
      stop_loss_pct: (1 - plan.stopPrice / plan.avgPrice) * 100,
      target_price: draft.target,
      budget_jpy: plan.amount,
      status: "planned",
    })
    .select("id");
  const id = (res.data as { id: string }[] | null)?.[0]?.id;
  if (res.error || !id) return { ok: false, error: SAVE_ERROR };
  const rows = plan.steps.flatMap((s, i) =>
    s.skip
      ? []
      : {
          plan_id: id,
          position: i + 1,
          when_kind: s.when,
          price: s.price,
          max_price: draft.maxPrice,
          qty: s.qty,
          order_kind: s.order,
          valid_until: addDays(input.today, draft.steps[i].validDays),
        },
  );
  const steps = await supabase.from("plan_steps").insert(rows);
  if (steps.error) {
    // 段階の無い計画を残さない
    await supabase.from("plans").delete().eq("id", id);
    return { ok: false, error: SAVE_ERROR };
  }
  const oldIds = ((old.data ?? []) as { id: string }[]).map((p) => p.id);
  if (oldIds.length > 0) {
    const cancel = await supabase.from("plans").update({ status: "cancelled" }).in("id", oldIds);
    if (cancel.error) return { ok: false, error: "新しい計画は保存しましたが、前の計画を取りやめにできませんでした" };
  }
  return { ok: true };
}

/** これから買う段階を「買った」か「取りやめ」にする。他のユーザーの段階は 0 件になりエラーを返す。 */
export async function updatePlanStep(
  supabase: SupabaseClient,
  id: unknown,
  status: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof id !== "string" || (status !== "done" && status !== "cancelled")) {
    return { ok: false, error: "段階が見つかりません" };
  }
  const res = await supabase
    .from("plan_steps")
    .update({ status })
    .eq("id", id)
    .eq("status", "waiting")
    .select("id");
  if (res.error) return { ok: false, error: SAVE_ERROR };
  return res.data?.length ? { ok: true } : { ok: false, error: "段階が見つかりません" };
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

