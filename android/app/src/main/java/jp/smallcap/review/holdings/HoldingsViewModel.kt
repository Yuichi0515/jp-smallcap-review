package jp.smallcap.review.holdings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class HoldingsState(
    val loading: Boolean = true,
    val error: String? = null,
    val data: HoldingsData? = null,
)

/** 取得に失敗したら空の配列にする（キャンセルは通す） */
private inline fun optional(block: () -> String): String =
    try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        "[]"
    }

class HoldingsViewModel(private val api: HoldingsApi) : ViewModel() {
    private val _state = MutableStateFlow(HoldingsState())
    val state: StateFlow<HoldingsState> = _state

    init {
        load()
    }

    fun load() {
        // 読み直すあいだも、前の内容を出しておく
        _state.value = _state.value.copy(loading = true, error = null)
        viewModelScope.launch {
            _state.value =
                try {
                    val data =
                        withContext(Dispatchers.IO) {
                            val plans = api.fetchPlans()
                            val codes = planCodes(plans)
                            val prices = if (codes.isEmpty()) "[]" else api.fetchPrices(codes)
                            // EDINET の指標と大量保有は補助の情報。失敗しても保有画面は出す
                            val edinet = if (codes.isEmpty()) "[]" else optional { api.fetchEdinetMetrics(codes) }
                            val activists = if (codes.isEmpty()) "[]" else optional { api.fetchActivistHoldings(codes) }
                            buildHoldings(plans, prices, edinet, activists)
                        }
                    HoldingsState(loading = false, data = data)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    HoldingsState(loading = false, error = HOLDINGS_LOAD_ERROR)
                }
        }
    }
}
