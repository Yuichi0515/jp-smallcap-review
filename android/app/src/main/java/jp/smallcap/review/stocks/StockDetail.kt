package jp.smallcap.review.stocks

import java.util.Locale
import jp.smallcap.review.RestReader
import jp.smallcap.review.candidates.formatYenJa
import jp.smallcap.review.enc
import jp.smallcap.review.holdings.NO_VALUE
import jp.smallcap.review.holdings.formatPct
import jp.smallcap.review.holdings.stockLabel
import jp.smallcap.review.hypotheses.createdDateJst
import jp.smallcap.review.signedPct
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

const val STOCK_LOAD_ERROR = "銘柄を読み込めませんでした"

/** グラフに出す営業日の数。Web の銘柄の画面と同じ */
private const val CHART_DAYS = 120

/** 見出し、値、補足の 1 組 */
data class KeyNumber(val label: String, val value: String, val note: String)

/** 保存した分析の、いちばん新しい 1 件 */
data class LatestReport(val date: String, val framework: String, val verdict: String, val body: String)

data class StockDetail(
    val code: String,
    val name: String,
    val market: String,
    /** 終値。古い順 */
    val closes: List<Double>,
    val lastDate: String?,
    val numbers: List<KeyNumber>,
    val report: LatestReport?,
)

private val FRAMEWORK = mapOf("kiyohara" to "清原流", "endo" to "遠藤流", "merged" to "合流")
internal val VERDICT = mapOf("buy_now" to "今すぐ買う", "watch" to "カタリストが出るまで監視", "avoid" to "手出し無用")

private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content

private fun JsonObject.num(key: String): Double? = str(key)?.toDoubleOrNull()?.takeIf { it.isFinite() }

private fun fixed(v: Double?): String = if (v == null) NO_VALUE else String.format(Locale.US, "%.2f", v)

/** まず見る 6 つの数字（Web の KeyNumbers と同じ）。指標が無ければ空 */
fun keyNumbers(metrics: JsonObject?, edinet: JsonObject?): List<KeyNumber> {
    val m = metrics ?: return emptyList()
    val asOf = m.str("net_cash_as_of")?.let { "$it 時点の現金" } ?: ""
    return listOf(
        KeyNumber("時価総額", formatYenJa(m.num("market_cap")), "売買代金 ${formatYenJa(m.num("avg_turnover_20d"))}"),
        KeyNumber("PER", fixed(m.num("per")), "現金を除くと ${fixed(edinet?.num("adjusted_per"))}"),
        KeyNumber("ネットキャッシュ比率", fixed(m.num("net_cash_ratio")), asOf),
        KeyNumber("売上の伸び", signedPct(m.num("growth_rate")), "営業利益 ${signedPct(m.num("op_growth"))}"),
        KeyNumber("配当利回り", formatPct(m.num("dividend_yield")), "配当性向 ${formatPct(m.num("payout_ratio"))}"),
        KeyNumber("オーナーの持ち株", formatPct(edinet?.num("owner_ratio")), ""),
    )
}

/** 銘柄の画面に出すものを読む。銘柄が無ければ失敗。EDINET の指標と分析は、読めなくても画面を出す */
fun loadStock(rest: RestReader, code: String): Result<StockDetail> =
    runCatching {
        fun rows(path: String): List<JsonObject> = (Json.parseToJsonElement(rest.get(path)) as JsonArray).map { it.jsonObject }
        fun optional(path: String): JsonObject? = runCatching { rows(path).firstOrNull() }.getOrNull()
        val only = "&code=eq." + enc(code)
        val stock = rows("stocks?select=code,name,market$only&limit=1").first()
        val prices =
            rows("adjusted_prices?select=trade_date,close$only&order=trade_date.desc&limit=$CHART_DAYS").filter { (it.num("close") ?: 0.0) > 0 }
        val metrics = rows("metrics_daily?select=*$only&order=metric_date.desc&limit=1").firstOrNull()
        val edinet = optional("metrics_edinet_daily?select=adjusted_per,owner_ratio$only&order=metric_date.desc&limit=1")
        val report = optional("analysis_reports?select=framework,verdict,body,created_at$only&order=created_at.desc&limit=1")
        StockDetail(
            code = code,
            name = stockLabel(stock.str("name"), code),
            market = stock.str("market") ?: "市場は不明",
            closes = prices.mapNotNull { it.num("close") }.reversed(),
            lastDate = prices.firstOrNull()?.str("trade_date"),
            numbers = keyNumbers(metrics, edinet),
            report =
                report?.let {
                    val framework = it.str("framework") ?: NO_VALUE
                    val verdict = it.str("verdict") ?: NO_VALUE
                    LatestReport(
                        date = createdDateJst(it.str("created_at") ?: ""),
                        framework = FRAMEWORK[framework] ?: framework,
                        verdict = VERDICT[verdict] ?: verdict,
                        body = it.str("body") ?: "",
                    )
                },
        )
    }
