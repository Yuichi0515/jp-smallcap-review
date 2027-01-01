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
    val type: String? = null,
    /** type が hypothesis_break で detail.hypothesis_id があるときの仮説の id */
    val hypothesisId: String? = null,
) {
    val isUnread: Boolean get() = readAt == null
}

/** 一覧の絞り込み */
enum class NotificationFilter { ALL, CATALYST }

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

        /** 種類の表示名（Web の RULE_LABELS と同じ文字）。未知や空は空文字 */
        fun typeLabel(type: String?): String =
            when (type) {
                "stop_loss" -> "損切り接近・割れ"
                "target" -> "目標価格到達"
                "new_candidate" -> "新規候補"
                "kiyohara_change" -> "清原流の判定変化"
                "volume_surge" -> "出来高急増"
                "review_due" -> "振り返り期日"
                "proposal_due" -> "改善提案"
                "catalyst_activist" -> "アクティビストの大量保有"
                "catalyst_kiyohara_realistic" -> "清原流（現実的）の判定変化"
                "catalyst_tob" -> "TOB・MBO"
                "catalyst_dividend" -> "増配"
                "earnings_date" -> "決算発表予定"
                "hypothesis_break" -> "仮説の破棄条件"
                else -> ""
            }

        /** 人間に作業を頼む通知なら、開く Web の画面。ほかの通知は null */
        fun requestPath(type: String?): String? =
            when (type) {
                "review_due" -> "/reviews"
                "proposal_due" -> "/proposals"
                else -> null
            }

        /** 各行の下の行。日付・種類・優先度の順で、空のものは足さない */
        fun metaLine(n: NotificationItem): String =
            listOfNotNull(
                n.notifyDate,
                typeLabel(n.type).ifEmpty { null },
                priorityLabel(n.priority).ifEmpty { null },
            ).joinToString(" ・ ")

        fun filter(items: List<NotificationItem>, filter: NotificationFilter): List<NotificationItem> =
            when (filter) {
                NotificationFilter.ALL -> items
                NotificationFilter.CATALYST -> items.filter { it.type?.startsWith("catalyst_") == true }
            }

        fun emptyMessage(filter: NotificationFilter): String =
            when (filter) {
                NotificationFilter.ALL -> "まだ通知はありません"
                NotificationFilter.CATALYST -> "カタリストの通知はありません"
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
