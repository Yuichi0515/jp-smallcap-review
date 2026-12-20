package jp.smallcap.review.hypotheses

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.OffsetDateTime
import java.time.ZoneId
import jp.smallcap.review.holdings.NO_VALUE
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

const val HYPOTHESIS_LOAD_ERROR = "仮説を読み込めませんでした"

/** 仮説につながる計画（plans の 1 行） */
data class PlanInfo(
    val entryPrice: Double?,
    /** 損切り率（%。20 = 20%） */
    val stopLossPct: Double?,
    val targetPrice: Double?,
    val budgetJpy: Double?,
    val status: String,
)

/** 仮説の詳細（Web の HypothesisDetail と同じ項目と、計画） */
data class HypothesisDetail(
    val id: String,
    val code: String,
    val name: String?,
    val body: String,
    val status: String,
    /** 日本時間の YYYY-MM-DD */
    val createdDate: String,
    val plans: List<PlanInfo>,
)

/** 取得だけ。書き込みはしない */
interface HypothesisApi {
    fun fetchHypothesis(id: String): String

    fun fetchPlans(hypothesisId: String): String
}

/** Web の STATUS_LABELS と同じ表示名。知らない値は「-」 */
fun hypothesisStatusLabel(status: String?): String =
    when (status) {
        "open" -> "検証中"
        "confirmed" -> "当たり"
        "rejected" -> "外れ"
        "closed" -> "終了"
        else -> NO_VALUE
    }

/** 計画の状態の表示名。知らない値はそのまま */
fun planStatusLabel(status: String): String =
    when (status) {
        "planned" -> "計画中"
        "holding" -> "保有中"
        "closed" -> "売却済み"
        "cancelled" -> "取りやめ"
        else -> status
    }

/** timestamptz の文字列を日本時間の YYYY-MM-DD にする。読めなければ先頭 10 文字 */
fun createdDateJst(createdAt: String): String =
    try {
        OffsetDateTime.parse(createdAt).atZoneSameInstant(ZoneId.of("Asia/Tokyo")).toLocalDate().toString()
    } catch (e: Exception) {
        createdAt.take(10)
    }

/** 損切り率（%）の表示。例: 20 → 「20%」、12.5 → 「12.5%」 */
fun formatStopLossPct(v: Double?): String =
    if (v == null) NO_VALUE else String.format(java.util.Locale.US, "%.1f%%", v).replace(".0%", "%")

private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content

private fun JsonObject.num(key: String): Double? = str(key)?.toDoubleOrNull()

private fun rows(json: String): List<JsonObject> = (Json.parseToJsonElement(json) as JsonArray).map { it.jsonObject }

/** hypotheses（stocks を埋め込んだもの）と plans の JSON から詳細を作る。見つからなければ null */
fun parseHypothesisDetail(hypothesisJson: String, plansJson: String): HypothesisDetail? {
    val h = rows(hypothesisJson).firstOrNull() ?: return null
    val id = h.str("id") ?: return null
    val code = h.str("code") ?: return null
    val status = h.str("status")?.takeIf { hypothesisStatusLabel(it) != NO_VALUE } ?: return null
    val name =
        when (val stock = h["stocks"]) {
            is JsonObject -> stock.str("name")
            is JsonArray -> (stock.firstOrNull() as? JsonObject)?.str("name")
            else -> null
        }
    return HypothesisDetail(
        id = id,
        code = code,
        name = name,
        body = h.str("body") ?: "",
        status = status,
        createdDate = createdDateJst(h.str("created_at") ?: ""),
        plans =
            rows(plansJson).map {
                PlanInfo(
                    entryPrice = it.num("entry_price"),
                    stopLossPct = it.num("stop_loss_pct"),
                    targetPrice = it.num("target_price"),
                    budgetJpy = it.num("budget_jpy"),
                    status = it.str("status") ?: NO_VALUE,
                )
            },
    )
}

/** 通知を押したときにアプリ内で開く仮説の id。hypothesis_break で detail.hypothesis_id があるときだけ */
fun hypothesisIdForNotification(type: String?, detailJson: String?): String? {
    if (type != "hypothesis_break" || detailJson.isNullOrBlank()) return null
    return try {
        Json.parseToJsonElement(detailJson).jsonObject.str("hypothesis_id")?.takeIf { it.isNotBlank() }
    } catch (e: Exception) {
        null
    }
}

/** 読み込みの結果。失敗・見つからないときは HYPOTHESIS_LOAD_ERROR */
fun loadHypothesisDetail(api: HypothesisApi, id: String): Result<HypothesisDetail> =
    try {
        parseHypothesisDetail(api.fetchHypothesis(id), api.fetchPlans(id))
            ?.let { Result.success(it) }
            ?: Result.failure(IllegalStateException(HYPOTHESIS_LOAD_ERROR))
    } catch (e: Exception) {
        Result.failure(IllegalStateException(HYPOTHESIS_LOAD_ERROR, e))
    }

/** Supabase の REST で読む。行の絞り込みは RLS が行うので、ログイン中のトークンを付ける */
class SupabaseHypothesisApi(
    private val supabaseUrl: String,
    private val publishableKey: String,
    private val accessToken: () -> String?,
) : HypothesisApi {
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

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    override fun fetchHypothesis(id: String): String =
        get("hypotheses?select=" + enc("id,code,body,status,created_at,stocks(name)") + "&id=eq." + enc(id) + "&limit=1")

    override fun fetchPlans(hypothesisId: String): String =
        get(
            "plans?select=" + enc("entry_price,stop_loss_pct,target_price,budget_jpy,status") +
                "&hypothesis_id=eq." + enc(hypothesisId) + "&order=created_at.asc",
        )
}
