package jp.smallcap.review

import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

private const val TOL = 0.000001

private fun expectedJson(path: String): JsonObject {
    val root = System.getProperty("repoRoot")
    return Json.parseToJsonElement(File(root, path).readText()).jsonObject
}

private fun JsonElement.dbl(): Double? = if (this is JsonNull) null else jsonPrimitive.double

private fun assertNear(msg: String, expected: Double?, actual: Double?) {
    if (expected == null) {
        assertNull("$msg は null", actual)
    } else {
        assertNotNull("$msg は null でない", actual)
        assertEquals(msg, expected, actual!!, TOL)
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class SummaryTest {
    @Before
    fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun tearDown() = Dispatchers.resetMain()

    @Test
    fun `保有評価額と損益が m5_summary の summary_cases すべてと差 0_000001 以内で一致する`() {
        val cases = expectedJson("android/tests/expected/m5_summary.json")["summary_cases"]!!.jsonArray
        assertTrue(cases.isNotEmpty())
        for (c in cases) {
            val name = c.jsonObject["name"]!!.jsonPrimitive.content
            val inputs =
                c.jsonObject["input"]!!.jsonObject["holdings"]!!.jsonArray.map {
                    val o = it.jsonObject
                    HoldingInput(
                        code = o["code"]!!.jsonPrimitive.content,
                        budget = o["budget"]!!.dbl()!!,
                        entry = o["entry"]!!.dbl(),
                        close = o["close"]!!.dbl(),
                    )
                }
            val exp = c.jsonObject["expected"]!!.jsonObject
            val r = calcSummary(inputs)
            assertNear("$name total_cost", exp["total_cost"]!!.dbl(), r.totalCost)
            assertNear("$name total_value", exp["total_value"]!!.dbl(), r.totalValue)
            assertNear("$name total_pnl", exp["total_pnl"]!!.dbl(), r.totalPnl)
            assertNear("$name total_pnl_pct", exp["total_pnl_pct"]!!.dbl(), r.totalPnlPct)
            val expRows = exp["holdings"]!!.jsonArray
            assertEquals(name, expRows.size, r.holdings.size)
            expRows.forEachIndexed { i, e ->
                val eo = e.jsonObject
                val a = r.holdings[i]
                assertEquals(name, eo["code"]!!.jsonPrimitive.content, a.code)
                assertNear("$name shares", eo["shares"]!!.dbl(), a.shares)
                assertNear("$name value", eo["value"]!!.dbl(), a.value)
                assertNear("$name pnl", eo["pnl"]!!.dbl(), a.pnl)
                assertNear("$name pnl_pct", eo["pnl_pct"]!!.dbl(), a.pnlPct)
                assertEquals(name, eo["price_missing"]!!.jsonPrimitive.boolean, a.priceMissing)
            }
        }
    }

    @Test
    fun `損切り・目標までの距離が m3_plan の distance_cases すべてと一致する`() {
        val cases = expectedJson("web/tests/expected/m3_plan.json")["distance_cases"]!!.jsonArray
        assertTrue(cases.isNotEmpty())
        for (c in cases) {
            val name = c.jsonObject["name"]!!.jsonPrimitive.content
            val i = c.jsonObject["input"]!!.jsonObject
            val e = c.jsonObject["expected"]!!.jsonObject
            val d = calcDistance(i["close"]!!.dbl()!!, i["stop"]!!.dbl()!!, i["target"]!!.dbl())
            assertNear("$name stop_distance", e["stop_distance"]!!.dbl(), d.stopDistance)
            assertNear("$name target_distance", e["target_distance"]!!.dbl(), d.targetDistance)
            assertEquals(name, e["near_stop"]!!.jsonPrimitive.boolean, d.nearStop)
            assertEquals(name, e["stop_broken"]!!.jsonPrimitive.boolean, d.stopBroken)
            assertEquals(name, e["target_reached"]!!.jsonPrimitive.boolean, d.targetReached)
        }
    }

    @Test
    fun `損切りラインはエントリー価格 × (1 − 損切り率 ÷ 100) で、率が無ければ 20 パーセント`() {
        assertEquals(800.0, stopPrice(1000.0, 20.0)!!, TOL)
        assertEquals(900.0, stopPrice(1000.0, 10.0)!!, TOL)
        assertEquals(800.0, stopPrice(1000.0, null)!!, TOL)
        assertNull(stopPrice(null, 20.0))
    }

    @Test
    fun `保有は plans の holding の行、終値は daily_prices の最新の close を使う`() {
        val plans =
            """[{"code":"1111","budget_jpy":"40000.00","entry_price":1000,"stop_loss_pct":20,"target_price":null},
               {"code":"2222","budget_jpy":30000,"entry_price":null,"stop_loss_pct":null,"target_price":null}]"""
        val prices = """[{"code":"1111","close":1100},{"code":"1111","close":900}]"""
        val h = parseHoldings(plans, prices)
        assertEquals(2, h.size)
        assertEquals(40000.0, h[0].budget, TOL)
        assertEquals(1100.0, h[0].close!!, TOL)
        assertNull(h[0].target)
        assertNull(h[1].close)
        assertEquals("1111", h[0].code)
    }

    private fun input(code: String, close: Double?, target: Double? = null) =
        HoldingInput(code, 40000.0, 1000.0, close, 20.0, target)

    @Test
    fun `要対応は損切り割れ、損切り接近、目標到達の順に並び、他の保有は入らない`() {
        val alerts =
            buildAlerts(
                listOf(
                    input("T", 1300.0, 1300.0),
                    input("N", 810.0),
                    input("OK", 1000.0, 1300.0),
                    input("B", 790.0),
                    input("NOPRICE", null),
                ),
            )
        assertEquals(listOf("B", "N", "T"), alerts.map { it.code })
        assertEquals(
            listOf(AlertKind.STOP_BROKEN, AlertKind.NEAR_STOP, AlertKind.TARGET_REACHED),
            alerts.map { it.kind },
        )
    }

    @Test
    fun `対応が必要な保有が無ければ要対応は 0 件`() {
        assertTrue(buildAlerts(listOf(input("OK", 1000.0, 1300.0))).isEmpty())
    }

    @Test
    fun `候補は最新の run_date の件数で、今日の新規候補 N 件（実行日）と出る`() {
        assertEquals("2026-12-14", parseRunDate("""[{"run_date":"2026-12-14"}]"""))
        assertNull(parseRunDate("[]"))
        assertEquals("今日の新規候補 3 件（2026-12-14）", candidateText(3, "2026-12-14"))
    }

    @Test
    fun `損益はプラスに符号が付き、円と パーセント で表示する`() {
        assertEquals("+4,000 円", signedYen(4000.0))
        assertEquals("-5,888 円", signedYen(-5888.0))
        assertEquals("+10.00%", signedPct(0.1))
        assertEquals("-7.41%", signedPct(-0.074074))
    }

    @Test
    fun `株価なしの保有は評価額の横に出すため priceMissing が立つ`() {
        val r = calcSummary(listOf(HoldingInput("3333", 30000.0, 500.0, null)))
        assertTrue(r.holdings[0].priceMissing)
    }

    private class FakeRepo(val result: Result<SummaryData>) : SummaryRepository {
        override suspend fun load(): SummaryData = result.getOrThrow()
    }

    @Test
    fun `読み込みに失敗したときサマリーを読めませんでしたと出して落ちない`() {
        val vm = SummaryViewModel(FakeRepo(Result.failure(RuntimeException("boom"))))
        assertEquals("サマリーを読めませんでした", vm.state.value.error)
        assertNull(vm.state.value.ui)
        assertTrue(!vm.state.value.loading)
    }

    @Test
    fun `設定が無くて接続先が無いときも落ちずにエラーを出す`() {
        assertEquals("サマリーを読めませんでした", SummaryViewModel(null).state.value.error)
    }

    @Test
    fun `読み込みに成功すると評価額と要対応と候補数が入る`() {
        val data = SummaryData(listOf(input("B", 790.0)), "2026-12-14", 2)
        val ui = SummaryViewModel(FakeRepo(Result.success(data))).state.value.ui!!
        assertEquals(1, ui.alerts.size)
        assertEquals(2, ui.candidateCount)
        assertEquals(1, ui.summary.holdings.size)
    }

    @Test
    fun `Web で開く は WEB_URL のホームを指す`() {
        assertEquals("https://example.vercel.app/", Config.webUrl("https://example.vercel.app", "/"))
    }
}
