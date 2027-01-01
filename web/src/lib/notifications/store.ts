import type { SupabaseClient } from "@supabase/supabase-js";

export type Priority = "high" | "mid" | "low";

export type NotificationRow = {
  id: string;
  type: string | null;
  title: string;
  body: string | null;
  code: string | null;
  priority: Priority | null;
  notifyDate: string | null;
  createdAt: string;
  readAt: string | null;
};

type Raw = {
  id: string;
  type: string | null;
  title: string;
  body: string | null;
  code: string | null;
  priority: Priority | null;
  notify_date: string | null;
  created_at: string;
  read_at: string | null;
};

const SAVE_ERROR = "既読にできませんでした。時間をおいてもう一度試してください";
const MAX_ROWS = 100;

/** ログイン中のユーザーの通知を新しい順に最大 100 件読む（RLS で自分の分だけ返る）。 */
export async function loadNotifications(supabase: SupabaseClient): Promise<NotificationRow[]> {
  const res = await supabase
    .from("notifications")
    .select("id, type, title, body, code, priority, notify_date, created_at, read_at")
    .order("created_at", { ascending: false })
    .limit(MAX_ROWS);
  if (res.error) throw new Error(`通知を読めませんでした: ${res.error.message}`);
  return ((res.data ?? []) as unknown as Raw[]).map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    code: r.code,
    priority: r.priority,
    notifyDate: r.notify_date,
    createdAt: r.created_at,
    readAt: r.read_at,
  }));
}

/** 人間に作業を頼む通知なら、開く画面を返す。ほかの通知は null。 */
export function requestPath(n: { type: string | null }): string | null {
  if (n.type === "review_due") return "/reviews";
  return n.type === "proposal_due" ? "/proposals" : null;
}

/** 未読（read_at が null）の数を数える。 */
export function countUnread(rows: { readAt: string | null }[]): number {
  return rows.filter((r) => r.readAt === null).length;
}

/** 未読の総数を DB で数える（ナビゲーション用）。読めなければ 0。 */
export async function loadUnreadCount(supabase: SupabaseClient): Promise<number> {
  const res = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  if (res.error) return 0;
  return res.count ?? 0;
}

/** 優先度の表示名。 */
export function priorityLabel(p: Priority | null): string {
  return p === "high" ? "高" : p === "mid" ? "中" : p === "low" ? "低" : "-";
}

/** 1 件を既読にする。 */
export async function markRead(
  supabase: SupabaseClient,
  id: unknown,
  now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof id !== "string" || !id) return { ok: false, error: "通知が見つかりません" };
  const { data, error } = await supabase
    .from("notifications")
    .update({ read_at: now.toISOString() })
    .eq("id", id)
    .select("id");
  if (error) return { ok: false, error: SAVE_ERROR };
  if (!data || data.length === 0) return { ok: false, error: "通知が見つかりません" };
  return { ok: true };
}

/** 自分の未読の通知をすべて既読にする（未読の行だけを更新する）。 */
export async function markAllRead(
  supabase: SupabaseClient,
  now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: now.toISOString() })
    .is("read_at", null);
  return error ? { ok: false, error: SAVE_ERROR } : { ok: true };
}
