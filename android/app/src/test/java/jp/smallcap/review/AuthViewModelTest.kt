package jp.smallcap.review

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

private class FakeAuthRepository(
    var restored: Boolean = false,
    var signInResult: Result<Unit> = Result.success(Unit),
) : AuthRepository {
    var signInCalls = 0
    var signOutCalls = 0

    override suspend fun restoreSession() = restored

    override suspend fun signIn(email: String, password: String): Result<Unit> {
        signInCalls++
        return signInResult
    }

    override suspend fun signOut() {
        signOutCalls++
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class AuthViewModelTest {
    @Before
    fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun tearDown() = Dispatchers.resetMain()

    @Test
    fun `メールかパスワードが空ならメッセージを出して問い合わせない`() {
        val repo = FakeAuthRepository()
        val vm = AuthViewModel(repo)
        vm.signIn("", "pass")
        assertEquals("メールとパスワードを入れてください", vm.state.value.error)
        vm.signIn("a@example.com", "")
        assertEquals("メールとパスワードを入れてください", vm.state.value.error)
        assertEquals(0, repo.signInCalls)
        assertFalse(vm.state.value.loggedIn)
    }

    @Test
    fun `成功でログイン済みになる`() {
        val repo = FakeAuthRepository()
        val vm = AuthViewModel(repo)
        vm.signIn("a@example.com", "pass")
        assertTrue(vm.state.value.loggedIn)
        assertNull(vm.state.value.error)
        assertEquals(1, repo.signInCalls)
    }

    @Test
    fun `失敗でエラー文が出る`() {
        val repo = FakeAuthRepository(signInResult = Result.failure(RuntimeException("secret-detail")))
        val vm = AuthViewModel(repo)
        vm.signIn("a@example.com", "pass")
        assertFalse(vm.state.value.loggedIn)
        assertEquals("ログインできませんでした", vm.state.value.error)
    }

    @Test
    fun `保存したセッションがあれば開き直してもログイン済み`() {
        val vm = AuthViewModel(FakeAuthRepository(restored = true))
        assertFalse(vm.state.value.checking)
        assertTrue(vm.state.value.loggedIn)
    }

    @Test
    fun `ログアウトでログイン画面に戻る`() {
        val repo = FakeAuthRepository(restored = true)
        val vm = AuthViewModel(repo)
        vm.signOut()
        assertFalse(vm.state.value.loggedIn)
        assertEquals(1, repo.signOutCalls)
    }

    @Test
    fun `設定がないときはクライアントを作らず案内を出す`() {
        assertNull(createSupabaseClientOrNull("", ""))
        val vm = AuthViewModel(null)
        assertNotNull(vm.configError)
        assertFalse(vm.state.value.checking)
        vm.signIn("a@example.com", "pass")
        assertFalse(vm.state.value.loggedIn)
    }
}
