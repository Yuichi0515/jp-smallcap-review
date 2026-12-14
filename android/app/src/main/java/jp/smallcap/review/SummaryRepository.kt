package jp.smallcap.review

import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.postgrest.from
import io.github.jan.supabase.postgrest.query.Columns
import io.github.jan.supabase.postgrest.query.Order
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

/** サマリーに必要な読み取り結果 */
data class SummaryData(
    val holdings: List<HoldingInput>,
    /** 最新の run_date。候補が無ければ null */
    val runDate: String?,
    val candidateCount: Int,
)

interface SummaryRepository {
    suspend fun load(): SummaryData
}

private fun JsonObject.num(key: String): Double? = (this[key] as? JsonPrimitive)?.content?.toDoubleOrNull()

private fun JsonObject.str(key: String): String? {
    val v = this[key]
    return if (v == null || v is JsonNull) null else (v as? JsonPrimitive)?.content
}

private fun rows(json: String): List<JsonObject> = (Json.parseToJsonElement(json) as JsonArray).map { it.jsonObject }

/** plans（holding）と最新の終値から保有の入力を作る。prices は trade_date の降順 */
fun parseHoldings(plansJson: String, pricesJson: String): List<HoldingInput> {
    val closeByCode = mutableMapOf<String, Double>()
    for (o in rows(pricesJson)) {
        val code = o.str("code") ?: continue
        val c = o.num("close")
        if (c != null && c > 0 && code !in closeByCode) closeByCode[code] = c
    }
    return rows(plansJson).mapNotNull { o ->
        val code = o.str("code") ?: return@mapNotNull null
        HoldingInput(
            code = code,
            budget = o.num("budget_jpy") ?: 0.0,
            entry = o.num("entry_price"),
            close = closeByCode[code],
            stopLossPct = o.num("stop_loss_pct"),
            target = o.num("target_price"),
        )
    }
}

/** 最新の run_date（run_date の降順で 1 行だけ読んだ結果から） */
fun parseRunDate(latestJson: String): String? = rows(latestJson).firstOrNull()?.str("run_date")

/** ログイン済みのクライアント（Auth を入れたもの）を渡す。問い合わせにはセッションのトークンが付き、RLS で自分の行だけが返る */
class SupabaseSummaryRepository(private val client: SupabaseClient) : SummaryRepository {
    override suspend fun load(): SummaryData {
        val plansJson =
            client.from("plans")
                .select(Columns.list("code", "budget_jpy", "entry_price", "stop_loss_pct", "target_price")) {
                    filter { eq("status", "holding") }
                }
                .data
        val codes = rows(plansJson).mapNotNull { it.str("code") }
        val pricesJson =
            if (codes.isEmpty()) {
                "[]"
            } else {
                client.from("daily_prices")
                    .select(Columns.list("code", "close")) {
                        filter { isIn("code", codes) }
                        order("trade_date", Order.DESCENDING)
                        limit(codes.size * 5L)
                    }
                    .data
            }
        val latest =
            client.from("candidates")
                .select(Columns.list("run_date")) {
                    order("run_date", Order.DESCENDING)
                    limit(1)
                }
                .data
        val runDate = parseRunDate(latest)
        val count =
            if (runDate == null) {
                0
            } else {
                rows(
                    client.from("candidates")
                        .select(Columns.list("code")) { filter { eq("run_date", runDate) } }
                        .data,
                ).size
            }
        return SummaryData(parseHoldings(plansJson, pricesJson), runDate, count)
    }
}
