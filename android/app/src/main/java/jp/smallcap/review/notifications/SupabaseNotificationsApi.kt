package jp.smallcap.review.notifications

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import jp.smallcap.review.hypotheses.hypothesisIdForNotification
import org.json.JSONArray
import org.json.JSONObject

/**
 * Supabase の REST（PostgREST）で notifications を読み書きする。
 * 行の絞り込みは RLS が行う。accessToken はログイン後のトークン（無ければ公開用の鍵）
 */
class SupabaseNotificationsApi(
    private val supabaseUrl: String,
    private val publishableKey: String,
    private val accessToken: () -> String?,
) : NotificationsApi {
    private fun open(pathAndQuery: String, method: String): HttpURLConnection {
        val conn = URL(supabaseUrl.trimEnd('/') + "/rest/v1/" + pathAndQuery).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 10_000
        conn.readTimeout = 15_000
        conn.setRequestProperty("apikey", publishableKey)
        conn.setRequestProperty("Authorization", "Bearer " + (accessToken() ?: publishableKey))
        conn.setRequestProperty("Content-Type", "application/json")
        return conn
    }

    private fun read(conn: HttpURLConnection): String {
        val code = conn.responseCode
        if (code !in 200..299) throw IllegalStateException("HTTP $code")
        return conn.inputStream.bufferedReader().use { it.readText() }
    }

    override fun fetch(limit: Int): List<NotificationItem> {
        val select = "id,title,body,code,priority,notify_date,created_at,read_at,type,detail"
        val conn = open("notifications?select=$select&order=created_at.desc&limit=$limit", "GET")
        try {
            val arr = JSONArray(read(conn))
            return (0 until arr.length()).map { i ->
                val o = arr.getJSONObject(i)
                NotificationItem(
                    id = o.getString("id"),
                    title = o.getString("title"),
                    body = o.str("body"),
                    code = o.str("code"),
                    priority = o.str("priority"),
                    notifyDate = o.str("notify_date"),
                    createdAt = o.getString("created_at"),
                    readAt = o.str("read_at"),
                    type = o.str("type"),
                    hypothesisId = hypothesisIdForNotification(o.str("type"), o.optJSONObject("detail")?.toString()),
                )
            }
        } finally {
            conn.disconnect()
        }
    }

    override fun markRead(id: String, readAt: String) =
        patch("notifications?id=eq." + URLEncoder.encode(id, "UTF-8"), readAt)

    override fun markAllRead(readAt: String) = patch("notifications?read_at=is.null", readAt)

    private fun patch(pathAndQuery: String, readAt: String) {
        val conn = open(pathAndQuery, "PATCH")
        try {
            conn.doOutput = true
            conn.outputStream.use { it.write(JSONObject().put("read_at", readAt).toString().toByteArray()) }
            read(conn)
        } finally {
            conn.disconnect()
        }
    }

    private fun JSONObject.str(key: String): String? = if (isNull(key)) null else getString(key)
}
