package jp.smallcap.review.candidates

import jp.smallcap.review.RestReader
import jp.smallcap.review.RestWriter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ManualCompaniesTest {
    @Before fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After fun tearDown() = Dispatchers.resetMain()

    private val added = """[{"code":"99310","stocks":{"name":"テスト商事"}},{"code":"991A0","stocks":{"name":"ＶＲ　Ａ"}}]"""
    private val one = """[{"code":"99310","name":"テスト商事","market":"スタンダード"}]"""
    private val two = """[{"code":"99310","name":"テスト商事","market":"スタンダード"},{"code":"99340","name":"テスト商会","market":null}]"""

    private fun reader(vararg tables: Pair<String, String>) =
        RestReader { path -> tables.toMap()[path.substringBefore('?')] ?: throw IllegalStateException("HTTP 500") }

    private val sent = mutableListOf<String>()
    private val writer = RestWriter { method, path, body -> sent += "$method $path ${body ?: ""}".trim() }

    // IO スレッドで動くので、終わるまで少し待つ
    private fun waitFor(vm: ManualCompaniesViewModel, done: (ManualState) -> Boolean): ManualState {
        repeat(200) { if (done(vm.state.value)) return vm.state.value else Thread.sleep(10) }
        throw AssertionError("終わらない: ${vm.state.value}")
    }

    @Test
    fun `会社ごとに、いちばん新しい指標と分析をつける`() {
        val rows =
            loadManualCompanies(
                reader(
                    "manual_candidates" to added,
                    "metrics_daily" to """[{"code":"99310","market_cap":5100000000,"temperature":"普通"},{"code":"99310","market_cap":1,"temperature":"過熱"}]""",
                    "analysis_reports" to """[{"code":"99310","verdict":"avoid","created_at":"2026-12-29T16:00:00Z"}]""",
                ),
            )
        assertEquals(ManualCompany("99310", "テスト商事", 5.1e9, "普通", "2026-12-30 に分析（手出し無用）"), rows[0])
        assertEquals(ManualCompany("991A0", "VR A", null, null, null), rows[1])
    }

    @Test
    fun `指標と分析が読めなくても、一覧は出す`() {
        assertEquals(2, loadManualCompanies(reader("manual_candidates" to added)).size)
    }

    @Test
    fun `1 社に決まれば、すぐ足して入力欄を空にする`() {
        val vm = ManualCompaniesViewModel(reader("rpc/search_companies" to one, "manual_candidates" to added), writer)
        vm.setQuery(" 9931 ")
        vm.search()
        val s = waitFor(vm) { it.rows != null }
        assertEquals(listOf("""POST manual_candidates?on_conflict=user_id,code {"code":"99310"}"""), sent)
        assertEquals("テスト商事を追加しました", s.message)
        assertEquals("", s.query)
    }

    @Test
    fun `複数あれば足さずに選択肢を出し、選んだ会社を足す`() {
        val vm = ManualCompaniesViewModel(reader("rpc/search_companies" to two, "manual_candidates" to added), writer)
        vm.setQuery("テスト")
        vm.search()
        val s = waitFor(vm) { it.found.isNotEmpty() }
        assertTrue(sent.isEmpty())
        assertEquals("市場は不明", s.found[1].market)
        vm.add(s.found[1])
        assertTrue(waitFor(vm) { it.rows != null }.found.isEmpty())
        assertEquals(listOf("""POST manual_candidates?on_conflict=user_id,code {"code":"99340"}"""), sent)
    }

    @Test
    fun `見つからないときと、読み書きの失敗は理由を出し、入力は残す`() {
        fun errorOf(rest: RestReader, w: RestWriter = writer): ManualState {
            val vm = ManualCompaniesViewModel(rest, w)
            vm.setQuery("ない")
            vm.search()
            return waitFor(vm) { it.error != null }
        }
        assertTrue(errorOf(reader("rpc/search_companies" to "[]")).error!!.contains("見つかりません"))
        assertEquals(MANUAL_SEARCH_ERROR, errorOf(reader()).error)
        val s = errorOf(reader("rpc/search_companies" to one)) { _, _, _ -> throw IllegalStateException("HTTP 500") }
        assertEquals(MANUAL_SAVE_ERROR, s.error)
        assertEquals("ない", s.query)
        assertFalse(s.busy)
    }

    @Test
    fun `外すときは、そのコードの行だけを消す`() {
        val vm = ManualCompaniesViewModel(reader("manual_candidates" to "[]"), writer)
        vm.remove(ManualCompany("99310", "テスト商事", null, null, null))
        assertEquals("テスト商事を外しました", waitFor(vm) { it.rows != null }.message)
        assertEquals(listOf("DELETE manual_candidates?code=eq.99310"), sent)
    }
}
