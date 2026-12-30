package jp.smallcap.review.hypotheses

import jp.smallcap.review.RestReader
import jp.smallcap.review.holdings.buildHoldings
import org.junit.Assert.*
import org.junit.Test

class HypothesisReviewTest {
    private val h = HypothesisDetail("h1", "0002", "E社", "本文", "open", "2026-11-14", emptyList())
    private val checks =
        """[{"disclosed_date":"2026-12-12","verdict":"warning","reasons":["会社予想が下がりました",3],"op_growth":0.08,"sales_growth":"0.124",
        "forecast_op_before":600000000,"forecast_op_now":560000000,"price_start":1150,"price_now":null},
        {"disclosed_date":"2026-09-12","verdict":"unknown"}]"""

    private fun rest(checksJson: String?) =
        RestReader { path ->
            when {
                path.startsWith("hypothesis_checks") -> checksJson ?: throw IllegalStateException("HTTP 500")
                path.contains("trade_date=lte.2026-11-14") -> """[{"close":1000}]"""
                else -> """[{"close":1120}]"""
            }
        }

    @Test
    fun `決算と比べた結果を読み、知らない判定の行は除く`() {
        val got = loadReview(rest(checks), h).checks!!
        assertEquals(1, got.size)
        assertTrue(got[0].warning)
        assertEquals(listOf("会社予想が下がりました"), got[0].reasons)
        assertEquals(0.124, got[0].salesGrowth!!, 1e-9)
        assertNull(got[0].priceNow)
    }

    @Test
    fun `作成日の終値と最新の終値を比べる`() {
        assertEquals(0.12, loadReview(rest(checks), h).change!!, 1e-9)
    }

    @Test
    fun `結果が読めないときは null、まだ無いときは空にして区別する`() {
        val failed = loadReview(rest(null), h)
        assertNull(failed.checks)
        assertEquals(0.12, failed.change!!, 1e-9)
        assertEquals(emptyList<HypothesisCheck>(), loadReview(rest("[]"), h).checks)
    }

    @Test
    fun `仮説の計画は、保有中を計画中より先に選ぶ`() {
        fun plan(status: String, entry: Int) =
            """{"code":"0002","status":"$status","entry_price":$entry,"stop_loss_pct":20,"hypothesis_id":"h1"}"""
        val data = buildHoldings("[${plan("planned", 900)},${plan("holding", 1150)}]", "[]")
        assertEquals(1150.0, planForHypothesis(data, "h1")!!.entry!!, 0.0)
        assertNull(planForHypothesis(data, "h2"))
        assertNull(planForHypothesis(null, "h1"))
    }
}
