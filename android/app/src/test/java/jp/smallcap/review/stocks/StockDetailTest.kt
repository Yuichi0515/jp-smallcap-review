package jp.smallcap.review.stocks

import jp.smallcap.review.RestReader
import org.junit.Assert.*
import org.junit.Test

class StockDetailTest {
    private fun rest(vararg tables: Pair<String, String>) =
        RestReader { path -> tables.toMap()[path.substringBefore('?')] ?: throw IllegalStateException("HTTP 500") }

    private val stock = "stocks" to """[{"code":"9001","name":"Ａ社","market":"グロース"}]"""
    private val prices =
        "adjusted_prices" to """[{"trade_date":"2026-12-29","close":948},{"trade_date":"2026-12-28","close":null},{"trade_date":"2026-12-26","close":"940.5"}]"""

    @Test
    fun `終値は古い順に並び、値の無い日は除く`() {
        val d = loadStock(rest(stock, prices, "metrics_daily" to "[]"), "9001").getOrThrow()
        assertEquals("A社", d.name)
        assertEquals(listOf(940.5, 948.0), d.closes)
        assertEquals("2026-12-29", d.lastDate)
    }

    @Test
    fun `指標が無く、EDINET と分析が読めなくても画面を出せる`() {
        val d = loadStock(rest(stock, prices, "metrics_daily" to "[]"), "9001").getOrThrow()
        assertTrue(d.numbers.isEmpty())
        assertNull(d.report)
    }

    @Test
    fun `まず見る数字と、いちばん新しい分析を出す`() {
        val metrics =
            """[{"market_cap":5800000000,"avg_turnover_20d":32000000,"per":8.4,"net_cash_ratio":0.62,"net_cash_as_of":"2026-09-30",
            "growth_rate":0.124,"op_growth":-0.18,"dividend_yield":0.021,"payout_ratio":null}]"""
        val report = """[{"framework":"merged","verdict":"watch","body":"本文","created_at":"2026-12-19T16:00:00Z"}]"""
        val d =
            loadStock(
                rest(
                    stock, prices, "metrics_daily" to metrics, "analysis_reports" to report,
                    "metrics_edinet_daily" to """[{"adjusted_per":4.1,"owner_ratio":0.412}]""",
                ),
                "9001",
            ).getOrThrow()
        assertEquals(listOf("58億円", "8.40", "0.62", "+12.4%", "2.1%", "41.2%"), d.numbers.map { it.value })
        assertEquals(
            listOf("売買代金 3200万円", "現金を除くと 4.10", "2026-09-30 時点の現金", "営業利益 −18.0%", "配当性向 -", ""),
            d.numbers.map { it.note },
        )
        assertEquals(LatestReport("2026-12-20", "合流", "カタリストが出るまで監視", "本文"), d.report)
    }

    @Test
    fun `銘柄が無いときと、読めないときは失敗にする`() {
        assertTrue(loadStock(rest("stocks" to "[]"), "0000").isFailure)
        assertTrue(loadStock(rest(), "9001").isFailure)
    }
}
