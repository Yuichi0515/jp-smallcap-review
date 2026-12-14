package jp.smallcap.review

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class AuthUiState(
    /** 保存したセッションを確かめている間は true */
    val checking: Boolean = true,
    val loggedIn: Boolean = false,
    val busy: Boolean = false,
    val error: String? = null,
)

/** ログインの状態の切り替え。repository が null のときは設定がない状態 */
class AuthViewModel(private val repository: AuthRepository?) : ViewModel() {
    companion object {
        const val EMPTY_MESSAGE = "メールとパスワードを入れてください"
        const val FAILED_MESSAGE = "ログインできませんでした"
    }

    private val _state = MutableStateFlow(AuthUiState(checking = repository != null))
    val state: StateFlow<AuthUiState> = _state.asStateFlow()

    /** 設定がないときの案内。あるときは null */
    val configError: String? = if (repository == null) Config.MISSING_MESSAGE else null

    init {
        if (repository != null) {
            viewModelScope.launch {
                val ok = runCatching { repository.restoreSession() }.getOrDefault(false)
                _state.update { it.copy(checking = false, loggedIn = ok) }
            }
        }
    }

    fun signIn(email: String, password: String) {
        val repo = repository ?: return
        if (email.isBlank() || password.isBlank()) {
            _state.update { it.copy(error = EMPTY_MESSAGE) }
            return
        }
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            // 失敗の中身（パスワードなど）は出さず、固定の文だけ見せる
            val result = repo.signIn(email.trim(), password)
            _state.update {
                if (result.isSuccess) {
                    it.copy(busy = false, loggedIn = true)
                } else {
                    it.copy(busy = false, error = FAILED_MESSAGE)
                }
            }
        }
    }

    fun signOut() {
        val repo = repository ?: return
        viewModelScope.launch {
            repo.signOut()
            _state.update { it.copy(loggedIn = false, error = null) }
        }
    }
}
