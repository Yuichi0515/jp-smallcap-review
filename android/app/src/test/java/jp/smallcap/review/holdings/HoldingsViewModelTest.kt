package jp.smallcap.review.holdings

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
class HoldingsViewModelTest {
    @Before fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After fun tearDown() = Dispatchers.resetMain()

    // IO スレッドで読むので、完了まで少し待つ
    private fun waitDone(vm: HoldingsViewModel): HoldingsState {
        repeat(200) { if (!vm.state.value.loading) return vm.state.value else Thread.sleep(10) }
        return vm.state.value
    }

    @Test
    fun `読み込みに失敗したら「保有を読めませんでした」を出して落ちない`() {
        val api =
            object : HoldingsApi {
                override fun fetchPlans(): String = throw IllegalStateException("HTTP 500")

                override fun fetchPrices(codes: List<String>): String = "[]"
            }
        val s = waitDone(HoldingsViewModel(api))
        assertEquals("保有を読めませんでした", s.error)
        assertFalse(s.loading)
    }

    @Test
    fun `EDINET の指標と大量保有の取得に失敗しても保有は表示され、エラーにならない`() {
        val plans = "[{\"code\":\"1111\",\"status\":\"holding\",\"entry_price\":1000,\"stop_loss_pct\":20," +
            "\"target_price\":null,\"stocks\":{\"name\":\"名\"},\"hypotheses\":null}]"
        val api =
            object : HoldingsApi {
                override fun fetchPlans(): String = plans

                override fun fetchPrices(codes: List<String>): String = "[{\"code\":\"1111\",\"close\":1100}]"

                override fun fetchEdinetMetrics(codes: List<String>): String = throw IllegalStateException("HTTP 500")

                override fun fetchActivistHoldings(codes: List<String>): String = throw IllegalStateException("HTTP 500")
            }
        val s = waitDone(HoldingsViewModel(api))
        assertNull(s.error)
        val row = s.data!!.holding[0]
        assertEquals(1100.0, row.close!!, 1e-9)
        assertNull(row.ncRatio)
        assertFalse(row.activist)
    }
}
