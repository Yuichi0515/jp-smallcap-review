package jp.smallcap.review.hypotheses

import jp.smallcap.review.RestReader
import jp.smallcap.review.enc
import jp.smallcap.review.holdings.HoldingsData
import jp.smallcap.review.holdings.PlanRow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

/** 決算 1 回分の検証（hypothesis_checks の 1 行） */
data class HypothesisCheck(
    val date: String,
    val warning: Boolean,
    val reasons: List<String>,
    val opGrowth: Double?,
    val salesGrowth: Double?,
    val forecastBefore: Double?,
    val forecastNow: Double?,
    val priceStart: Double?,
    val priceNow: Double?,
)

/** 仮説を現実と比べた結果。checks は新しい順で、読めなければ null。change は作成からの株価の変化 */
data class HypothesisReview(val checks: List<HypothesisCheck>?, val change: Double?)

private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content

private fun JsonObject.num(key: String): Double? = str(key)?.toDoubleOrNull()?.takeIf { it.isFinite() }

private fun parseCheck(o: JsonObject): HypothesisCheck? {
    val verdict = o.str("verdict")
    if (verdict != "on_track" && verdict != "warning") return null
    return HypothesisCheck(
        date = o.str("disclosed_date") ?: "",
        warning = verdict == "warning",
        reasons = (o["reasons"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content },
        opGrowth = o.num("op_growth"),
        salesGrowth = o.num("sales_growth"),
        forecastBefore = o.num("forecast_op_before"),
        forecastNow = o.num("forecast_op_now"),
        priceStart = o.num("price_start"),
        priceNow = o.num("price_now"),
    )
}

/** 決算と比べた結果と、作成日（休みなら直前の営業日）からの株価の変化を読む。片方が読めなくても、もう片方は出す */
fun loadReview(rest: RestReader, h: HypothesisDetail): HypothesisReview {
    fun rows(path: String) = (Json.parseToJsonElement(rest.get(path)) as JsonArray).map { it.jsonObject }

    fun close(until: String): Double? =
        rows("adjusted_prices?select=close&code=eq.${enc(h.code)}&close=gt.0$until&order=trade_date.desc&limit=1").firstOrNull()?.num("close")
    val checks =
        runCatching {
            rows(
                "hypothesis_checks?select=disclosed_date,verdict,reasons,op_growth,sales_growth,forecast_op_before,forecast_op_now," +
                    "price_start,price_now&hypothesis_id=eq.${enc(h.id)}&order=disclosed_date.desc",
            ).mapNotNull(::parseCheck)
        }.getOrNull()
    val change =
        runCatching {
            val start = close("&trade_date=lte." + enc(h.createdDate))
            val now = close("")
            if (start == null || now == null) null else now / start - 1
        }.getOrNull()
    return HypothesisReview(checks, change)
}

/** 仮説につながる計画の行。保有中があればそれを、無ければ計画中のものを返す */
fun planForHypothesis(data: HoldingsData?, id: String): PlanRow? = data?.let { it.holding + it.watching }?.firstOrNull { it.hypothesisId == id }
