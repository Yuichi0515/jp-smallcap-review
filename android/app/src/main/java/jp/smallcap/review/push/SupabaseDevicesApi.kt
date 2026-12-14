package jp.smallcap.review.push

import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Supabase の REST で devices に upsert する。user_id は DB の既定値（auth.uid()）が入る */
class SupabaseDevicesApi(
    private val supabaseUrl: String,
    private val publishableKey: String,
    private val accessToken: suspend () -> String?,
) : DevicesApi {
    override suspend fun upsert(fcmToken: String) {
        val bearer = accessToken() ?: publishableKey
        withContext(Dispatchers.IO) {
            val url = supabaseUrl.trimEnd('/') + "/rest/v1/devices?on_conflict=fcm_token"
            val conn = URL(url).openConnection() as HttpURLConnection
            try {
                conn.requestMethod = "POST"
                conn.connectTimeout = 10_000
                conn.readTimeout = 15_000
                conn.setRequestProperty("apikey", publishableKey)
                conn.setRequestProperty("Authorization", "Bearer $bearer")
                conn.setRequestProperty("Content-Type", "application/json")
                conn.setRequestProperty("Prefer", "resolution=merge-duplicates,return=minimal")
                conn.doOutput = true
                conn.outputStream.use {
                    it.write(JSONObject().put("fcm_token", fcmToken).toString().toByteArray())
                }
                val code = conn.responseCode
                if (code !in 200..299) throw IllegalStateException("HTTP $code")
            } finally {
                conn.disconnect()
            }
        }
    }
}
