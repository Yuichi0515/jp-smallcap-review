package jp.smallcap.review.holdings

import java.io.File
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

private fun plan(code: String, status: String, entry: Double?, target: Double?, hyp: String?): String {
    val h = if (hyp == null) "null" else "{\"status\":\"$hyp\"}"
    return "{\"code\":\"$code\",\"status\":\"$status\",\"entry_price\":${entry ?: "null"},\"stop_loss_pct\":20," +
        "\"target_price\":${target ?: "null"},\"stocks\":{\"name\":\"名$code\"},\"hypotheses\":$h}"
}

private fun price(code: String, close: Double?) = "{\"code\":\"$code\",\"close\":${close ?: "null"}}"

class HoldingsLogicTest {
    @Test
    fun `保有と監視に分かれ、銘柄名と現在値と損切りラインが出る`() {
        val plans = "[" + plan("1111", "holding", 1000.0, 1300.0, "open") + "," + plan("2222", "planned", 500.0, null, null) + "]"
        val prices = "[" + price("1111", 1100.0) + "," + price("2222", 520.0) + "]"
        val d = buildHoldings(plans, prices)
        assertEquals(listOf("1111"), d.holding.map { it.code })
        assertEquals(listOf("2222"), d.watching.map { it.code })
        assertEquals("名1111", d.holding[0].name)
        assertEquals(1100.0, d.holding[0].close!!, 1e-9)
        assertEquals(800.0, d.holding[0].stop!!, 1e-9)
        assertEquals(400.0, d.watching[0].stop!!, 1e-9) // 監視はエントリー価格から計算
    }

    @Test
    fun `距離は m3_plan の distance_cases と一致し、色が付く`() {
        val root = System.getProperty("repoRoot")
        val cases =
            Json.parseToJsonElement(File(root, "web/tests/expected/m3_plan.json").readText())
                .jsonObject["distance_cases"]!!.jsonArray
        assertTrue(cases.isNotEmpty())
        for (c in cases) {
            val inp = c.jsonObject["input"]!!.jsonObject
            val exp = c.jsonObject["expected"]!!.jsonObject
            val close = inp["close"]!!.jsonPrimitive.double
            val stop = inp["stop"]!!.jsonPrimitive.double
            val target = inp["target"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double
            // 損切り率 20% なので entry = stop / 0.8 にして、損切りラインを stop に合わせる
            val plans = "[" + plan("9999", "holding", stop / 0.8, target, null) + "]"
            val row = buildHoldings(plans, "[" + price("9999", close) + "]").holding[0]
            assertEquals(exp["stop_distance"]!!.jsonPrimitive.double, row.stopDistance!!, 1e-6)
            val td = exp["target_distance"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.double
            if (td == null) assertNull(row.targetDistance) else assertEquals(td, row.targetDistance!!, 1e-6)
            val broken = exp["stop_broken"]!!.jsonPrimitive.boolean
            val near = exp["near_stop"]!!.jsonPrimitive.boolean
            val reached = exp["target_reached"]!!.jsonPrimitive.boolean
            val tone = if (broken || near) RowTone.RED else if (reached) RowTone.GREEN else RowTone.NORMAL
            assertEquals(c.toString(), tone, row.tone)
        }
    }

    @Test
    fun `損切り割れと接近は赤、目標到達は緑、それ以外は通常`() {
        val plans =
            "[" + listOf("1", "2", "3", "4").joinToString(",") { plan(it, "holding", 1000.0, 1300.0, null) } + "]"
        val prices = "[" + price("1", 790.0) + "," + price("2", 820.0) + "," + price("3", 1300.0) + "," + price("4", 1000.0) + "]"
        val tones = buildHoldings(plans, prices).holding.map { it.tone }
        assertEquals(listOf(RowTone.RED, RowTone.RED, RowTone.GREEN, RowTone.NORMAL), tones)
    }

    @Test
    fun `仮説の状態は open が検証中、confirmed が当たり、rejected が外れ、closed が終了、無ければ -`() {
        assertEquals("検証中", hypothesisLabel("open"))
        assertEquals("当たり", hypothesisLabel("confirmed"))
        assertEquals("外れ", hypothesisLabel("rejected"))
        assertEquals("終了", hypothesisLabel("closed"))
        assertEquals("-", hypothesisLabel(null))
        val d = buildHoldings("[" + plan("1", "holding", 1000.0, null, null) + "]", "[]")
        assertEquals("-", d.holding[0].hypothesis)
    }

    @Test
    fun `終値が無い銘柄は現在値と距離が -`() {
        val d = buildHoldings("[" + plan("1", "holding", 1000.0, 1300.0, "open") + "]", "[" + price("1", null) + "]")
        val r = d.holding[0]
        assertNull(r.close)
        assertEquals("-", formatYen(r.close))
        assertEquals("-", formatPct(r.stopDistance))
        assertEquals("-", formatPct(r.targetDistance))
        assertEquals(RowTone.NORMAL, r.tone)
    }

    @Test
    fun `保有も監視も 0 件なら両方空`() {
        assertEquals(HoldingsData(emptyList(), emptyList()), buildHoldings("[]", "[]"))
        assertEquals("保有と監視中の銘柄はありません", HOLDINGS_EMPTY)
    }
}
