package jp.smallcap.review.holdings

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** 計画と終値の生の JSON を返す。取得だけで、書き込みはしない */
interface HoldingsApi {
    fun fetchPlans(): String
    fun fetchPrices(codes: List<String>): String

    /** metrics_edinet_daily（銘柄コードの一覧で、metric_date の降順） */
    fun fetchEdinetMetrics(codes: List<String>): String = "[]"

    /** large_holdings のうち is_activist=true の行 */
    fun fetchActivistHoldings(codes: List<String>): String = "[]"
}

/** Supabase の REST で読む。行の絞り込みは RLS が行うので、ログイン中のトークンを付ける */
class SupabaseHoldingsApi(
    private val supabaseUrl: String,
    private val publishableKey: String,
    private val accessToken: () -> String?,
) : HoldingsApi {
    private fun get(pathAndQuery: String): String {
        val conn = URL(supabaseUrl.trimEnd('/') + "/rest/v1/" + pathAndQuery).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "GET"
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

    override fun fetchPlans(): String {
        val select = "code,status,entry_price,stop_loss_pct,target_price,budget_jpy,hypothesis_id,stocks(name),hypotheses(status,body)"
        return get("plans?select=" + URLEncoder.encode(select, "UTF-8") + "&status=in.(holding,planned)&order=created_at.asc")
    }

    override fun fetchPrices(codes: List<String>): String {
        val list = URLEncoder.encode(codes.joinToString(",", "(", ")"), "UTF-8")
        return get("adjusted_prices?select=code,close&code=in.$list&order=trade_date.desc&limit=${codes.size * HISTORY_DAYS}")
    }

    override fun fetchEdinetMetrics(codes: List<String>): String {
        val list = URLEncoder.encode(codes.joinToString(",", "(", ")"), "UTF-8")
        val select = "code,metric_date,nc_ratio_realistic,adjusted_per,kiyohara_level"
        return get("metrics_edinet_daily?select=" + URLEncoder.encode(select, "UTF-8") + "&code=in.$list&order=metric_date.desc")
    }

    override fun fetchActivistHoldings(codes: List<String>): String {
        val list = URLEncoder.encode(codes.joinToString(",", "(", ")"), "UTF-8")
        return get("large_holdings?select=code,is_activist&code=in.$list&is_activist=eq.true")
    }
}
