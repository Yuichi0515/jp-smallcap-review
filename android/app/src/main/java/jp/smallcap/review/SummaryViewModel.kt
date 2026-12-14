package jp.smallcap.review

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/** サマリー画面に出す値 */
data class SummaryUi(
    val summary: SummaryResult,
    val alerts: List<AlertItem>,
    val runDate: String?,
    val candidateCount: Int,
)

data class SummaryState(
    val loading: Boolean = true,
    val error: String? = null,
    val ui: SummaryUi? = null,
)

const val SUMMARY_LOAD_ERROR = "サマリーを読めませんでした"

class SummaryViewModel(private val repo: SummaryRepository?) : ViewModel() {
    private val _state = MutableStateFlow(SummaryState())
    val state: StateFlow<SummaryState> = _state

    init {
        load()
    }

    fun load() {
        if (repo == null) {
            _state.value = SummaryState(loading = false, error = SUMMARY_LOAD_ERROR)
            return
        }
        _state.value = SummaryState(loading = true)
        viewModelScope.launch {
            _state.value =
                try {
                    val d = repo.load()
                    SummaryState(
                        loading = false,
                        ui = SummaryUi(calcSummary(d.holdings), buildAlerts(d.holdings), d.runDate, d.candidateCount),
                    )
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    SummaryState(loading = false, error = SUMMARY_LOAD_ERROR)
                }
        }
    }
}
