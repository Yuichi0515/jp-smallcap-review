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
)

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

/** plans の JSON から銘柄コードを重複なしで取り出す */
fun planCodes(plansJson: String): List<String> = rows(plansJson).mapNotNull { it.str("code") }.distinct()

/**
 * plans（stocks と hypotheses を埋め込んだもの）と終値から、保有と監視の行を作る。
 * 距離は SummaryCalc の calcDistance、損切りラインは stopPrice（エントリー価格 × (1 − 損切り率)）を使う
 */
fun buildHoldings(plansJson: String, pricesJson: String): HoldingsData {
    val closes = latestCloses(pricesJson)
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
            )
        }
    return HoldingsData(all.filter { it.holding }, all.filterNot { it.holding })
}
