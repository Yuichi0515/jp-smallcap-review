package jp.smallcap.review.notifications

/** 通知 1 件分（Web の NotificationRow と同じ項目） */
data class NotificationItem(
    val id: String,
    val title: String,
    val body: String?,
    val code: String?,
    val priority: String?,
    val notifyDate: String?,
    val createdAt: String,
    val readAt: String?,
) {
    val isUnread: Boolean get() = readAt == null
}

/** 通知の取得と既読の書き込み。本番は Supabase の REST、テストでは差し替える */
interface NotificationsApi {
    /** created_at の新しい順に最大 limit 件 */
    fun fetch(limit: Int): List<NotificationItem>

    fun markRead(id: String, readAt: String)

    /** 未読（read_at が null）の通知をすべて readAt にする */
    fun markAllRead(readAt: String)
}

/** 読み込みと既読の処理。画面からはこのクラスだけを呼ぶ */
class NotificationsRepository(
    private val api: NotificationsApi,
    private val nowIso: () -> String,
) {
    companion object {
        const val MAX_ROWS = 100
        const val LOAD_ERROR = "通知を読めませんでした"

        /** 優先度の表示名。未設定や未知の値は空文字 */
        fun priorityLabel(priority: String?): String =
            when (priority) {
                "high" -> "高"
                "mid" -> "中"
                "low" -> "低"
                else -> ""
            }

        fun unreadCount(items: List<NotificationItem>): Int = items.count { it.isUnread }
    }

    /** 読み込みに失敗したときは例外を投げず、LOAD_ERROR を返す */
    fun load(): Result<List<NotificationItem>> =
        try {
            Result.success(api.fetch(MAX_ROWS))
        } catch (e: Exception) {
            Result.failure(IllegalStateException(LOAD_ERROR, e))
        }

    /** 既読にして、更新後の一覧を返す（すでに既読ならそのまま） */
    fun markRead(items: List<NotificationItem>, id: String): List<NotificationItem> {
        val target = items.firstOrNull { it.id == id } ?: return items
        if (!target.isUnread) return items
        val now = nowIso()
        api.markRead(id, now)
        return items.map { if (it.id == id) it.copy(readAt = now) else it }
    }

    fun markAllRead(items: List<NotificationItem>): List<NotificationItem> {
        if (unreadCount(items) == 0) return items
        val now = nowIso()
        api.markAllRead(now)
        return items.map { if (it.isUnread) it.copy(readAt = now) else it }
    }
}
