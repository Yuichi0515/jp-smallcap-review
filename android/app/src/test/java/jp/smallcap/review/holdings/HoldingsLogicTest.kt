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

    private val onePlan = "[" + plan("1111", "holding", 1000.0, 1300.0, "open") + "]"
    private val onePrice = "[" + price("1111", 1100.0) + "]"

    private fun edinet(code: String, date: String, nc: String, per: String, k: String) =
        "{\"code\":\"$code\",\"metric_date\":\"$date\",\"nc_ratio_realistic\":$nc,\"adjusted_per\":$per,\"kiyohara_level\":$k}"

    @Test
    fun `EDINET の指標は metric_date が最新の行の値を使う`() {
        val new = edinet("1111", "2026-12-18", "0.5234", "7.456", "\"ultimate_1x\"")
        val old = edinet("1111", "2026-12-17", "0.1", "5.0", "\"none\"")
        val r = buildHoldings(onePlan, onePrice, "[$old,$new]").holding[0]
        assertEquals(0.5234, r.ncRatio!!, 1e-9)
        assertEquals("ultimate_1x", r.kiyohara)
        // 並び順が逆でも同じ
        val r2 = buildHoldings(onePlan, onePrice, "[$new,$old]").holding[0]
        assertEquals(0.5234, r2.ncRatio!!, 1e-9)
    }

    @Test
    fun `実質NC比率と修正PERの表示`() {
        assertEquals("実質NC比率 52.3%", formatNcRatio(0.5234))
        assertEquals("修正PER 7.46", formatAdjustedPer(7.456))
    }

    @Test
    fun `清原流の表示`() {
        assertEquals("清原流 現実的な 0.5 倍超え", kiyoharaLabel("realistic_0_5x"))
        assertEquals("清原流 究極の 1 倍超え", kiyoharaLabel("ultimate_1x"))
        assertEquals("清原流 該当なし", kiyoharaLabel("none"))
        assertEquals("清原流 other_x", kiyoharaLabel("other_x"))
    }

    @Test
    fun `指標の行が無いとき 3 つの値はすべて「-」`() {
        val r = buildHoldings(onePlan, onePrice, "[]").holding[0]
        assertEquals("実質NC比率 -", formatNcRatio(r.ncRatio))
        assertEquals("修正PER -", formatAdjustedPer(r.adjustedPer))
        assertEquals("清原流 -", kiyoharaLabel(r.kiyohara))
    }

    @Test
    fun `is_activist=true の行がある銘柄にだけアクティビストの印が付く`() {
        val plans = "[" + plan("1111", "holding", 1000.0, null, null) + "," + plan("2222", "planned", 500.0, null, null) + "]"
        val act = "[{\"code\":\"1111\",\"is_activist\":true},{\"code\":\"1111\",\"is_activist\":true}]"
        val d = buildHoldings(plans, "[]", "[]", act)
        assertTrue(d.holding[0].activist)
        assertFalse(d.watching[0].activist)
    }
}
