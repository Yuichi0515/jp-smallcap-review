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

class HoldingsViewModel(private val api: HoldingsApi) : ViewModel() {
    private val _state = MutableStateFlow(HoldingsState())
    val state: StateFlow<HoldingsState> = _state

    init {
        load()
    }

    fun load() {
        _state.value = HoldingsState(loading = true)
        viewModelScope.launch {
            _state.value =
                try {
                    val data =
                        withContext(Dispatchers.IO) {
                            val plans = api.fetchPlans()
                            val codes = planCodes(plans)
                            buildHoldings(plans, if (codes.isEmpty()) "[]" else api.fetchPrices(codes))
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
