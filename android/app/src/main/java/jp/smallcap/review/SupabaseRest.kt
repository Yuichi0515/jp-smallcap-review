package jp.smallcap.review

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** Supabase の REST から読むだけの入口。テストでは差し替える */
fun interface RestReader {
    /** path は「テーブル名?条件」。JSON の配列を文字列で返す */
    fun get(path: String): String
}

/** 値を URL に入れられる形にする */
fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

/** 「in.(a,b)」の形の条件 */
fun inList(values: Collection<String>): String = "in." + enc(values.joinToString(",", "(", ")"))

/** 行の絞り込みは RLS が行うので、ログイン中のトークンを付ける */
class SupabaseRest(
    private val supabaseUrl: String,
    private val publishableKey: String,
    private val accessToken: () -> String?,
) : RestReader {
    override fun get(path: String): String {
        val conn = URL(supabaseUrl.trimEnd('/') + "/rest/v1/" + path).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 10_000
            conn.readTimeout = 15_000
            conn.setRequestProperty("apikey", publishableKey)
            conn.setRequestProperty("Authorization", "Bearer " + (accessToken() ?: publishableKey))
            val code = conn.responseCode
            if (code !in 200..299) throw IllegalStateException("HTTP $code")
            return conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }
}
