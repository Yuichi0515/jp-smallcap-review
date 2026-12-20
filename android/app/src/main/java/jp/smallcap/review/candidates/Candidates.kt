package jp.smallcap.review.candidates

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import jp.smallcap.review.holdings.NO_VALUE
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

const val CANDIDATES_LOAD_ERROR = "候補を読み込めませんでした"
const val CANDIDATES_EMPTY = "まだ候補がありません"

/** Web の STRATEGIES と同じ順（清原流が先頭） */
enum class Strategy(val key: String, val label: String) {
    KIYOHARA("kiyohara", "清原流"),
    ENDO("endo", "遠藤流"),
}

/** 候補 1 行（Web の CandidateRow と同じ項目） */
data class CandidateRow(
    val code: String,
    val name: String?,
    val score: Double?,
    val rank: Double?,
    val marketCap: Double?,
    val avgTurnover20d: Double?,
    val kiyoharaLevel: String?,
    val temperature: String?,
    val reasons: JsonElement?,
)

data class CandidatesResult(val runDate: String?, val rows: List<CandidateRow>)

/** 取得だけ。書き込みはしない */
interface CandidatesApi {
    /** 戦略の最新の run_date を 1 件（降順） */
    fun fetchLatestRunDate(strategy: Strategy): String

    fun fetchCandidates(strategy: Strategy, runDate: String): String

    fun fetchMetrics(runDate: String, codes: List<String>): String
}

/** Web の formatYen と同じ。億円・万円で表示し、小数 1 桁まで。値が無いときは「-」 */
fun formatYenJa(value: Double?): String {
    if (value == null || !value.isFinite()) return NO_VALUE
    val sign = if (value < 0) "-" else ""
    val abs = Math.abs(value)
    return when {
        abs >= 1e8 -> "$sign${trim(abs / 1e8)}億円"
        abs >= 1e4 -> "$sign${trim(abs / 1e4)}万円"
        else -> "$sign${Math.round(abs)}円"
    }
}

/** 小数 1 桁まで。末尾の .0 は消す */
private fun trim(n: Double): String = String.format(java.util.Locale.US, "%.1f", n).removeSuffix(".0")

/** Web の formatScore と同じ */
fun formatScore(value: Double?): String = if (value == null || !value.isFinite()) NO_VALUE else trim(value)

/** 順位の表示。無ければ「-」 */
fun formatRank(value: Double?): String = if (value == null || !value.isFinite()) NO_VALUE else value.toLong().toString()

/** Web の formatReasons と同じ。{metric, points} の配列を「pbr（2点）、per」の形にする。形が違う要素は読み飛ばす */
fun formatReasons(reasons: JsonElement?): String {
    if (reasons !is JsonArray) return ""
    return reasons.mapNotNull { r ->
        val obj = r as? JsonObject ?: return@mapNotNull null
        val metric = (obj["metric"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return@mapNotNull null
        val points = (obj["points"] as? JsonPrimitive)?.takeIf { !it.isString && it !is JsonNull }?.content?.toDoubleOrNull()
        if (points == null) metric else "$metric（${numberText(points)}点）"
    }.joinToString("、")
}

/** JavaScript の数値の文字列化に合わせる（2.0 → 「2」） */
private fun numberText(v: Double): String = if (v == Math.floor(v) && Math.abs(v) < 1e15) v.toLong().toString() else v.toString()

private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content
private fun JsonObject.num(key: String): Double? = str(key)?.toDoubleOrNull()?.takeIf { it.isFinite() }
private fun rows(json: String): List<JsonObject> = (Json.parseToJsonElement(json) as JsonArray).map { it.jsonObject }

/** 最新の run_date の JSON から日付を取り出す。無ければ null */
fun parseRunDate(json: String): String? = rows(json).firstOrNull()?.str("run_date")

/** 候補（stocks を埋め込んだもの）と指標の JSON を行にする。順位の昇順で、順位なしは最後 */
fun buildCandidateRows(candidatesJson: String, metricsJson: String): List<CandidateRow> {
    val byCode = rows(metricsJson).mapNotNull { m -> m.str("code")?.let { it to m } }.toMap()
    return rows(candidatesJson)
        .mapNotNull { c ->
            val code = c.str("code") ?: return@mapNotNull null
            val m = byCode[code]
            val name =
                when (val stock = c["stocks"]) {
                    is JsonObject -> stock.str("name")
                    is JsonArray -> (stock.firstOrNull() as? JsonObject)?.str("name")
                    else -> null
                }
            CandidateRow(
                code = code,
                name = name,
                score = c.num("score"),
                rank = c.num("rank"),
                marketCap = m?.num("market_cap"),
                avgTurnover20d = m?.num("avg_turnover_20d"),
                kiyoharaLevel = m?.str("kiyohara_level"),
                temperature = m?.str("temperature"),
                reasons = c["reasons"],
            )
        }
        .sortedBy { it.rank ?: Double.POSITIVE_INFINITY }
}

/** 戦略ごとに最新の実行日の候補を読む。失敗は CANDIDATES_LOAD_ERROR */
fun loadCandidates(api: CandidatesApi, strategy: Strategy): Result<CandidatesResult> =
    try {
        val runDate = parseRunDate(api.fetchLatestRunDate(strategy))
        if (runDate == null) {
            Result.success(CandidatesResult(null, emptyList()))
        } else {
            val candidatesJson = api.fetchCandidates(strategy, runDate)
            val codes = rows(candidatesJson).mapNotNull { it.str("code") }
            val metricsJson = if (codes.isEmpty()) "[]" else api.fetchMetrics(runDate, codes)
            Result.success(CandidatesResult(runDate, buildCandidateRows(candidatesJson, metricsJson)))
        }
    } catch (e: Exception) {
        Result.failure(IllegalStateException(CANDIDATES_LOAD_ERROR, e))
    }

/** Supabase の REST で読む。行の絞り込みは RLS が行うので、ログイン中のトークンを付ける */
class SupabaseCandidatesApi(
    private val supabaseUrl: String,
    private val publishableKey: String,
    private val accessToken: () -> String?,
) : CandidatesApi {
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

    override fun fetchLatestRunDate(strategy: Strategy): String =
        get("candidates?select=run_date&strategy=eq.${enc(strategy.key)}&order=run_date.desc&limit=1")

    override fun fetchCandidates(strategy: Strategy, runDate: String): String =
        get(
            "candidates?select=" + enc("code,score,rank,reasons,stocks(name)") +
                "&strategy=eq.${enc(strategy.key)}&run_date=eq.${enc(runDate)}&order=rank.asc",
        )

    override fun fetchMetrics(runDate: String, codes: List<String>): String =
        get(
            "metrics_daily?select=" + enc("code,market_cap,avg_turnover_20d,kiyohara_level,temperature") +
                "&metric_date=eq.${enc(runDate)}&code=in." + enc(codes.joinToString(",", "(", ")")),
        )
}
