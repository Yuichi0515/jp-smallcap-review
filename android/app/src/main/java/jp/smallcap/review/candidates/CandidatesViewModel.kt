package jp.smallcap.review.candidates

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class CandidatesState(
    val strategy: Strategy = Strategy.KIYOHARA,
    val loading: Boolean = true,
    val error: String? = null,
    val result: CandidatesResult? = null,
)

class CandidatesViewModel(private val api: CandidatesApi) : ViewModel() {
    private val _state = MutableStateFlow(CandidatesState())
    val state: StateFlow<CandidatesState> = _state

    init {
        load(Strategy.KIYOHARA)
    }

    fun load(strategy: Strategy = _state.value.strategy) {
        _state.value = CandidatesState(strategy = strategy)
        viewModelScope.launch {
            val r = withContext(Dispatchers.IO) { loadCandidates(api, strategy) }
            // 読み込み中に戦略を切り替えられていたら、古い結果は捨てる
            if (_state.value.strategy != strategy) return@launch
            _state.value = CandidatesState(strategy, false, r.exceptionOrNull()?.let { CANDIDATES_LOAD_ERROR }, r.getOrNull())
        }
    }
}
