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
}
