package jp.smallcap.review.holdings

import jp.smallcap.review.calcDistance
import jp.smallcap.review.stopPrice
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

const val NO_VALUE = "-"
const val HOLDINGS_LOAD_ERROR = "保有を読めませんでした"
const val HOLDINGS_EMPTY = "保有と監視中の銘柄はありません"

/** 行の色。損切り割れ・接近は赤、目標到達は緑 */
enum class RowTone { NORMAL, RED, GREEN }

data class PlanRow(
    val code: String,
    val name: String,
    val holding: Boolean,
    val close: Double?,
    val stop: Double?,
    /** 損切りまで（割合。例: 0.1 = 10%）。終値か損切りラインが無ければ null */
    val stopDistance: Double?,
    val targetDistance: Double?,
    val hypothesis: String,
    val tone: RowTone,
    /** 実質NC比率（割合）。EDINET の指標が無ければ null */
    val ncRatio: Double? = null,
    val adjustedPer: Double? = null,
    val kiyohara: String? = null,
    /** large_holdings に is_activist=true の行がある */
    val activist: Boolean = false,
    /** つながっている仮説の id。無ければ null（押すと Web の銘柄ページを開く） */
    val hypothesisId: String? = null,
)

/** 銘柄ごとの EDINET の指標（最新の日付の行） */
data class EdinetMetrics(val ncRatio: Double?, val adjustedPer: Double?, val kiyohara: String?)

data class HoldingsData(val holding: List<PlanRow>, val watching: List<PlanRow>)

/** 仮説の状態の表示。仮説が無い・知らない値は「-」 */
fun hypothesisLabel(status: String?): String =
    when (status) {
        "open" -> "検証中"
        "confirmed" -> "当たり"
        "rejected" -> "外れ"
        "closed" -> "終了"
        else -> NO_VALUE
    }

fun formatYen(v: Double?): String = if (v == null) NO_VALUE else String.format(java.util.Locale.US, "%,.0f", v)

/** 割合を「12.3%」の形にする */
fun formatPct(v: Double?): String = if (v == null) NO_VALUE else String.format(java.util.Locale.US, "%.1f%%", v * 100)

private fun JsonObject.num(key: String): Double? = (this[key] as? JsonPrimitive)?.content?.toDoubleOrNull()

private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content

private fun rows(json: String): List<JsonObject> = (Json.parseToJsonElement(json) as JsonArray).map { it.jsonObject }

private fun JsonObject.embedded(key: String): JsonObject? = this[key] as? JsonObject

/** prices は trade_date の降順。銘柄ごとに最初の正の終値を使う */
fun latestCloses(pricesJson: String): Map<String, Double> {
    val m = mutableMapOf<String, Double>()
    for (o in rows(pricesJson)) {
        val code = o.str("code") ?: continue
        val c = o.num("close")
        if (c != null && c > 0 && code !in m) m[code] = c
    }
    return m
}

/** metrics_edinet_daily の行から、銘柄ごとに metric_date が最も新しい行の値を取る（並び順には頼らない） */
fun latestEdinetMetrics(json: String): Map<String, EdinetMetrics> {
    val newest = mutableMapOf<String, Pair<String, JsonObject>>()
    for (o in rows(json)) {
        val code = o.str("code") ?: continue
        val date = o.str("metric_date") ?: ""
        val cur = newest[code]
        if (cur == null || date > cur.first) newest[code] = date to o
    }
    return newest.mapValues { (_, v) ->
        EdinetMetrics(v.second.num("nc_ratio_realistic"), v.second.num("adjusted_per"), v.second.str("kiyohara_level"))
    }
}

/** large_holdings（is_activist=true で絞ったもの）から、アクティビストが入っている銘柄コードを取る */
fun activistCodes(json: String): Set<String> =
    rows(json).filter { (it["is_activist"] as? JsonPrimitive)?.content == "true" }.mapNotNull { it.str("code") }.toSet()

fun formatNcRatio(v: Double?): String = "実質NC比率 " + formatPct(v)

fun formatAdjustedPer(v: Double?): String =
    "修正PER " + (if (v == null) NO_VALUE else String.format(java.util.Locale.US, "%.2f", v))

/** 清原流の水準の表示。知らない文字列はそのまま、無ければ「-」 */
fun kiyoharaLabel(level: String?): String =
    "清原流 " +
        when (level) {
            null -> NO_VALUE
            "realistic_0_5x" -> "現実的な 0.5 倍超え"
            "ultimate_1x" -> "究極の 1 倍超え"
            "none" -> "該当なし"
            else -> level
        }

/** plans の JSON から銘柄コードを重複なしで取り出す */
fun planCodes(plansJson: String): List<String> = rows(plansJson).mapNotNull { it.str("code") }.distinct()

/**
 * plans（stocks と hypotheses を埋め込んだもの）と終値から、保有と監視の行を作る。
 * 距離は SummaryCalc の calcDistance、損切りラインは stopPrice（エントリー価格 × (1 − 損切り率)）を使う
 */
fun buildHoldings(
    plansJson: String,
    pricesJson: String,
    edinetJson: String = "[]",
    activistJson: String = "[]",
): HoldingsData {
    val closes = latestCloses(pricesJson)
    val edinet = latestEdinetMetrics(edinetJson)
    val activists = activistCodes(activistJson)
    val all = rows(plansJson).mapNotNull { o ->
            val code = o.str("code") ?: return@mapNotNull null
            val status = o.str("status")
            if (status != "holding" && status != "planned") return@mapNotNull null
            val close = closes[code]
            val stop = stopPrice(o.num("entry_price"), o.num("stop_loss_pct"))
            val d = if (close != null && stop != null) calcDistance(close, stop, o.num("target_price")) else null
            val tone =
                if (d == null) RowTone.NORMAL
                else if (d.stopBroken || d.nearStop) RowTone.RED
                else if (d.targetReached) RowTone.GREEN
                else RowTone.NORMAL
            PlanRow(
                code = code,
                name = o.embedded("stocks")?.str("name") ?: code,
                holding = status == "holding",
                close = close,
                stop = stop,
                stopDistance = d?.stopDistance,
                targetDistance = d?.targetDistance,
                hypothesis = hypothesisLabel(o.embedded("hypotheses")?.str("status")),
                tone = tone,
                ncRatio = edinet[code]?.ncRatio,
                adjustedPer = edinet[code]?.adjustedPer,
                kiyohara = edinet[code]?.kiyohara,
                activist = code in activists,
                hypothesisId = o.str("hypothesis_id"),
            )
        }
    return HoldingsData(all.filter { it.holding }, all.filterNot { it.holding })
}
