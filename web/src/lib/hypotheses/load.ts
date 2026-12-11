import type { SupabaseClient } from "@supabase/supabase-js";

export const HYPOTHESIS_STATUSES = ["open", "confirmed", "rejected", "closed"] as const;
export type HypothesisStatus = (typeof HYPOTHESIS_STATUSES)[number];

export const STATUS_LABELS: Record<HypothesisStatus, string> = {
  open: "検証中",
  confirmed: "当たり",
  rejected: "外れ",
  closed: "終了",
};

export const EXCERPT_LENGTH = 60;

export type HypothesisRow = {
  id: string;
  code: string;
  name: string | null;
  excerpt: string;
  status: HypothesisStatus;
  createdDate: string;
};

type RawHypothesis = {
  id: string;
  code: string;
  body: string;
  status: string;
  created_at: string;
  stocks: { name: string } | { name: string }[] | null;
};

/** 本文の先頭だけを出す。改行は空白にし、長ければ省略記号をつける。 */
export function excerpt(body: string, max = EXCERPT_LENGTH): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : flat;
}

/** 状態ごとにまとめる。各状態の中は入力の順（新しい順）を保つ。 */
export function groupByStatus(rows: HypothesisRow[]): Record<HypothesisStatus, HypothesisRow[]> {
  const out: Record<HypothesisStatus, HypothesisRow[]> = {
    open: [],
    confirmed: [],
    rejected: [],
    closed: [],
  };
  for (const r of rows) out[r.status].push(r);
  return out;
}

/** ログイン中のユーザーの仮説を新しい順に読む（RLS で自分の分だけ返る）。 */
export async function loadHypotheses(supabase: SupabaseClient): Promise<HypothesisRow[]> {
  const res = await supabase
    .from("hypotheses")
    .select("id, code, body, status, created_at, stocks(name)")
    .order("created_at", { ascending: false });
  if (res.error) throw new Error(`仮説を読めませんでした: ${res.error.message}`);
  const raw = (res.data ?? []) as unknown as RawHypothesis[];
  return raw
    .filter((h) => (HYPOTHESIS_STATUSES as readonly string[]).includes(h.status))
    .map((h) => {
      const stock = Array.isArray(h.stocks) ? h.stocks[0] : h.stocks;
      return {
        id: h.id,
        code: h.code,
        name: stock?.name ?? null,
        excerpt: excerpt(h.body),
        status: h.status as HypothesisStatus,
        createdDate: h.created_at.slice(0, 10),
      };
    });
}
