import Link from "next/link";
import { countUnread, loadNotifications, priorityLabel } from "@/lib/notifications/store";
import { createClient } from "@/lib/supabase/server";
import { markAllReadAction, markReadAction } from "./actions";

/** 通知の一覧。新しい順に最大 100 件を出し、既読にできる。 */
export default async function NotificationsPage() {
  const supabase = await createClient();
  const rows = await loadNotifications(supabase);
  const unread = countUnread(rows);

  return (
    <main>
      <h1>通知</h1>
      <p>未読 {unread} 件</p>
      {unread > 0 ? (
        <form action={markAllReadAction}>
          <button type="submit">すべて既読にする</button>
        </form>
      ) : null}

      {rows.length === 0 ? <p>まだ通知はありません</p> : null}
      {rows.map((n) => {
        const href = n.type === "review_due" ? "/reviews" : n.code ? `/stocks/${encodeURIComponent(n.code)}` : null;
        return (
        <section key={n.id} style={n.readAt === null ? { fontWeight: "bold" } : undefined}>
          <h2 style={{ fontSize: "1rem", margin: "0.5rem 0 0" }}>
            {href ? <Link href={href}>{n.title}</Link> : n.title}
          </h2>
          <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{n.body}</p>
          <p style={{ margin: 0 }}>
            {n.notifyDate ?? "-"} / 優先度 {priorityLabel(n.priority)}
          </p>
          {n.readAt === null ? (
            <form action={markReadAction}>
              <input type="hidden" name="id" value={n.id} />
              <button type="submit">既読にする</button>
            </form>
          ) : null}
        </section>
        );
      })}
    </main>
  );
}
