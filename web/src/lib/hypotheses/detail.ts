import type { SupabaseClient } from "@supabase/supabase-js";
import { CONDITION_COLUMNS, type HypothesisConditions, readConditions } from "./conditions";
import { HYPOTHESIS_STATUSES, type HypothesisStatus } from "./load";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type HypothesisDetail = {
  id: string;
  code: string;
  name: string | null;
  body: string;
  status: HypothesisStatus;
  createdDate: string;
  conditions: HypothesisConditions;
};

type RawDetail = Record<string, unknown> & {
  id: string;
  code: string;
  body: string;
  status: string;
  created_at: string;
  stocks: { name: string } | { name: string }[] | null;
};

/** 文字列が状態（open / confirmed / rejected / closed）なら、その状態を返す。それ以外は null。 */
export function parseStatus(value: unknown): HypothesisStatus | null {
  return typeof value === "string" && (HYPOTHESIS_STATUSES as readonly string[]).includes(value)
    ? (value as HypothesisStatus)
    : null;
}

/** 仮説を 1 件読む。RLS で他のユーザーの分は見えないので、無ければ null（404 にする）。 */
export async function loadHypothesis(
  supabase: SupabaseClient,
  id: string,
): Promise<HypothesisDetail | null> {
  if (!UUID_RE.test(id)) return null;
  const res = await supabase
    .from("hypotheses")
    .select(`id, code, body, status, created_at, stocks(name), ${CONDITION_COLUMNS}`)
    .eq("id", id)
    .limit(1);
  if (res.error) throw new Error(`仮説を読めませんでした: ${res.error.message}`);
  const h = ((res.data ?? []) as unknown as RawDetail[])[0];
  const status = h ? parseStatus(h.status) : null;
  if (!h || !status) return null;
  const stock = Array.isArray(h.stocks) ? h.stocks[0] : h.stocks;
  return {
    id: h.id,
    code: h.code,
    name: stock?.name ?? null,
    body: h.body,
    status,
    createdDate: h.created_at.slice(0, 10),
    conditions: readConditions(h),
  };
}

export type UpdateStatusResult = { ok: true } | { ok: false; error: string };

/** 仮説の状態を更新する。他のユーザーの仮説や存在しない id は、更新された行が 0 件になりエラーを返す。 */
export async function updateHypothesisStatus(
  supabase: SupabaseClient,
  id: unknown,
  status: unknown,
): Promise<UpdateStatusResult> {
  const next = parseStatus(status);
  if (!next) return { ok: false, error: "状態が正しくありません" };
  if (typeof id !== "string" || !UUID_RE.test(id)) {
    return { ok: false, error: "仮説が見つかりません" };
  }
  const { data, error } = await supabase
    .from("hypotheses")
    .update({ status: next })
    .eq("id", id)
    .select("id");
  if (error) return { ok: false, error: "更新できませんでした。時間をおいてもう一度試してください" };
  if (!data || data.length === 0) return { ok: false, error: "仮説が見つかりません" };
  return { ok: true };
}
