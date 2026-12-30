package jp.smallcap.review.home

import jp.smallcap.review.candidates.TargetCompany
import jp.smallcap.review.holdings.*
import org.junit.Assert.*
import org.junit.Test

class HomeTasksTest {
    /** 購入株価 1,000 円、損切り 800 円、予算 1 万円の保有を、終値と目標から作る */
    private fun row(code: String, close: Int, target: Int? = null): PlanRow {
        val plan =
            """[{"code":"$code","status":"holding","entry_price":1000,"stop_loss_pct":20,"target_price":$target,
            "budget_jpy":10000,"hypothesis_id":"h1","stocks":{"name":"Ａ$code"},"hypotheses":{"status":"open","body":"本文"}}]"""
        val prices = """[{"code":"$code","close":$close},{"code":"$code","close":990},{"code":"$code","close":null}]"""
        return buildHoldings(plan, prices).holding.single()
    }

    @Test
    fun `損切り割れ、接近、目標到達、分析、通知の順に並べる`() {
        val holdings = listOf(row("1", 1100), row("2", 1300, 1200), row("3", 820), row("4", 700))
        val tasks = buildHomeTasks(holdings, listOf(TargetCompany("8", "A社", emptyList()), TargetCompany("9", "B社", emptyList())), 2)
        assertEquals(listOf("A4を売るか決める", "A3を売るか決める", "A2を売るか決める", "候補の 2 社を分析する", "通知を 2 件読む"), tasks.map { it.title })
        assertEquals(listOf(true, true, false, false, false), tasks.map { it.urgent })
        assertEquals(
            listOf("損切りラインを割っています", "損切りまで 2.4%", "目標の 1,200円に届きました"),
            tasks.take(3).map { it.detail },
        )
        assertEquals("A社、B社", tasks[3].detail)
        assertEquals(TaskTarget.Notifications, tasks.last().target)
    }

    @Test
    fun `何も無ければ空にする`() = assertTrue(buildHomeTasks(listOf(row("1", 1100)), emptyList(), 0).isEmpty())

    @Test
    fun `株数、損益、古い順の終値、仮説の本文が入る`() {
        val r = row("1", 1100)
        assertEquals(10.0, r.profit.qty!!, 1e-9)
        assertEquals(1000.0, r.profit.yen!!, 1e-6)
        assertEquals(0.1, r.profit.rate!!, 1e-9)
        assertEquals(listOf(990.0, 1100.0), r.history)
        assertEquals("本文", r.hypothesisBody)
        assertEquals(Profit(null, null, null), calcProfit(null, 10000.0, 1100.0))
        assertEquals(Profit(10.0, null, null), calcProfit(1000.0, 10000.0, null))
    }

    @Test
    fun `損切りを 0、目標を 1 とした位置を出し、範囲の外は端に寄せる`() {
        assertEquals(RulerPositions(0.5f, 0.75f), rulerPositions(800.0, 1000.0, 1100.0, 1200.0))
        assertEquals(0f, rulerPositions(800.0, 1000.0, 700.0, 1200.0)!!.close)
        assertEquals(1f, rulerPositions(800.0, 1000.0, 1500.0, 1200.0)!!.close)
        assertEquals(0.909f, rulerPositions(800.0, 1000.0, 1100.0, null)!!.close, 0.001f)
        assertNull(rulerPositions(800.0, 1000.0, 900.0, 800.0))
    }

    @Test
    fun `終値の線は、高い値ほど上になり、2 つ未満なら出さない`() {
        val line = chartLine(listOf(100.0, 200.0), 150.0)!!
        assertEquals(0.94f, line.ys[0], 0.001f)
        assertEquals(0.06f, line.ys[1], 0.001f)
        assertEquals(0.5f, line.entryY!!, 0.001f)
        assertEquals(listOf(0.5f, 0.5f), chartLine(listOf(100.0, 100.0), null)!!.ys)
        assertNull(chartLine(listOf(100.0), null))
    }

    @Test
    fun `株価は小数 2 桁まで、名前が無ければコードを出す`() {
        assertEquals("1,234.5円", formatPrice(1234.5))
        assertEquals("-", formatPrice(null))
        assertEquals("1234", stockLabel(" ", "1234"))
        assertEquals("Zenken", stockLabel("Ｚｅｎｋｅｎ", "1234"))
    }
}
