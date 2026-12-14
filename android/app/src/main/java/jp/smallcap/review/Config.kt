package jp.smallcap.review

/** 設定値の確認と、Web の URL の組み立て */
object Config {
    const val MISSING_MESSAGE = "設定がありません（local.properties を確認してください）"

    /** 必須の設定が空なら案内の文を、そろっていれば null を返す */
    fun validate(supabaseUrl: String, supabasePublishableKey: String): String? =
        if (supabaseUrl.isBlank() || supabasePublishableKey.isBlank()) MISSING_MESSAGE else null

    /** 「Web で開く」用の URL。webUrl が空なら null。末尾と先頭の / は重ならないようにする */
    fun webUrl(webUrl: String, path: String): String? {
        if (webUrl.isBlank()) return null
        return webUrl.trimEnd('/') + "/" + path.trimStart('/')
    }
}
