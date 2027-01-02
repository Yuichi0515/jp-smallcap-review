package jp.smallcap.review

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** Supabase の REST から読むだけの入口。テストでは差し替える */
fun interface RestReader {
    /** path は「テーブル名?条件」。JSON の配列を文字列で返す */
    fun get(path: String): String
}

/** Supabase の REST に書き込む入口。テストでは差し替える */
fun interface RestWriter {
    /** body は JSON。無ければ null。失敗は例外にする */
    fun send(method: String, path: String, body: String?)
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
) : RestReader, RestWriter {
    override fun get(path: String): String = request("GET", path, null)

    /** もうある行を足そうとしたときは、何もしないで成功にする（path に on_conflict を付ける） */
    override fun send(method: String, path: String, body: String?) {
        request(method, path, body)
    }

    private fun request(method: String, path: String, body: String?): String {
        val conn = URL(supabaseUrl.trimEnd('/') + "/rest/v1/" + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 10_000
            conn.readTimeout = 15_000
            conn.setRequestProperty("apikey", publishableKey)
            conn.setRequestProperty("Authorization", "Bearer " + (accessToken() ?: publishableKey))
            if (method != "GET") conn.setRequestProperty("Prefer", "resolution=ignore-duplicates,return=minimal")
            if (body != null) {
                conn.setRequestProperty("Content-Type", "application/json")
                conn.doOutput = true
                conn.outputStream.use { it.write(body.toByteArray()) }
            }
            val code = conn.responseCode
            if (code !in 200..299) throw IllegalStateException("HTTP $code")
            return conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }
}
