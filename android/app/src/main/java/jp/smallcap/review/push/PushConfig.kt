package jp.smallcap.review.push

/** 通知（FCM）まわりの設定の確認と、画面に出す文 */
object PushConfig {
    const val NOT_CONFIGURED = "通知の設定がありません"
    const val NOT_GRANTED = "通知が許可されていません"

    /** Firebase の 4 つの値がすべて入っているときだけ true（1 つでも空なら初期化しない） */
    fun isConfigured(projectId: String, appId: String, apiKey: String, senderId: String): Boolean =
        listOf(projectId, appId, apiKey, senderId).none { it.isBlank() }

    /** 通知タブの上に出す案内。問題が無ければ null */
    fun banner(configured: Boolean, permissionDenied: Boolean): String? =
        when {
            !configured -> NOT_CONFIGURED
            permissionDenied -> NOT_GRANTED
            else -> null
        }
}
