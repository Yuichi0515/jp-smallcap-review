import type { SupabaseClient } from "@supabase/supabase-js";

export type BacktestPeriods = {
  trainFrom: string;
  trainTo: string;
  testFrom: string;
  testTo: string;
};

export type BacktestRequestInput = BacktestPeriods & { conditionId: string };

export type RequestResult = { ok: true; id: string } | { ok: false; error: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** YYYY-MM-DD の実在する日付なら UTC 0 時のミリ秒を返す。違えば null。 */
function parseDate(s: string): number | null {
  if (!DATE_RE.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().slice(0, 10) === s ? t : null;
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** 期間の入力を確かめる。誤りがあれば日本語のメッセージを返し、問題なければ null。 */
export function validatePeriods(input: BacktestPeriods, today: string = todayIso()): string | null {
  const labels: [string, string][] = [
    ["調整用の開始日", input.trainFrom],
    ["調整用の終了日", input.trainTo],
    ["確認用の開始日", input.testFrom],
    ["確認用の終了日", input.testTo],
  ];
  for (const [label, value] of labels) {
    if (parseDate(value) === null) return `${label}は YYYY-MM-DD の形で入れてください`;
  }
  if (input.trainFrom > input.trainTo) return "調整用の開始日は終了日以前にしてください";
  if (input.trainTo >= input.testFrom) return "確認用の開始日は調整用の終了日より後にしてください";
  if (input.testFrom > input.testTo) return "確認用の開始日は終了日以前にしてください";
  if (input.testTo >= today) return "確認用の終了日は今日より前にしてください";
  return null;
}

/** 指標がある期間を、暦日で半分に分けた初期値を返す。前半が調整用、後半が確認用。 */
export function defaultPeriods(firstMetricDate: string, lastMetricDate: string): BacktestPeriods {
  const first = parseDate(firstMetricDate);
  const last = parseDate(lastMetricDate);
  if (first === null || last === null || first > last) {
    throw new Error("指標の期間が正しくありません");
  }
  const days = Math.round((last - first) / DAY_MS) + 1;
  // 奇数日なら前半を 1 日多くする。
  const trainDays = days - Math.floor(days / 2);
  return {
    trainFrom: firstMetricDate,
    trainTo: isoDate(first + (trainDays - 1) * DAY_MS),
    testFrom: isoDate(first + trainDays * DAY_MS),
    testTo: lastMetricDate,
  };
}

/** 条件の版を写して、過去検証の依頼（requested）を保存する。 */
export async function requestBacktest(
  supabase: SupabaseClient,
  input: BacktestRequestInput,
  today: string = todayIso(),
): Promise<RequestResult> {
  const invalid = validatePeriods(input, today);
  if (invalid) return { ok: false, error: invalid };

  const cond = await supabase
    .from("screening_conditions")
    .select("id, strategy, params")
    .eq("id", input.conditionId)
    .maybeSingle();
  if (cond.error) {
    return { ok: false, error: `条件を読めませんでした: ${cond.error.message}` };
  }
  if (!cond.data) return { ok: false, error: "条件が見つかりません" };

  const running = await supabase
    .from("backtests")
    .select("id")
    .eq("condition_id", input.conditionId)
    .in("status", ["requested", "running"])
    .limit(1);
  if (running.error) {
    return { ok: false, error: `過去検証を確かめられませんでした: ${running.error.message}` };
  }
  if ((running.data ?? []).length > 0) {
    return { ok: false, error: "実行中の過去検証があります" };
  }

  const ins = await supabase
    .from("backtests")
    .insert({
      strategy: cond.data.strategy,
      condition_id: cond.data.id,
      params: cond.data.params,
      train_from: input.trainFrom,
      train_to: input.trainTo,
      test_from: input.testFrom,
      test_to: input.testTo,
      status: "requested",
    })
    .select("id")
    .single();
  if (ins.error) return { ok: false, error: `依頼を保存できませんでした: ${ins.error.message}` };
  return { ok: true, id: (ins.data as { id: string }).id };
}
