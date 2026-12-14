package jp.smallcap.review

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import jp.smallcap.review.notifications.NotificationsRepository
import jp.smallcap.review.notifications.NotificationsScreen
import jp.smallcap.review.notifications.SupabaseNotificationsApi
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import io.github.jan.supabase.auth.auth

private val TAB_TITLES = listOf("通知", "サマリー", "保有")
private const val SUMMARY_TAB = 1

class MainActivity : ComponentActivity() {
    // ログインと読み込みで同じクライアント（同じセッション）を使う
    private val supabase by lazy {
        createSupabaseClientOrNull(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY)
    }

    private val authViewModel: AuthViewModel by viewModels {
        object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T {
                return AuthViewModel(supabase?.let { SupabaseAuthRepository(it) }) as T
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                val state by authViewModel.state.collectAsState()
                when {
                    state.checking -> Unit
                    state.loggedIn ->
                        App(
                            onSignOut = authViewModel::signOut,
                            // RLS で自分の通知だけを読むため、ログイン中のトークンを渡す
                            accessToken = { supabase?.auth?.currentAccessTokenOrNull() },
                        )
                    else -> LoginScreen(state, authViewModel.configError, authViewModel::signIn)
                }
            }
        }
    }
}

@Composable
fun App(onSignOut: () -> Unit = {}, accessToken: () -> String? = { null }) {
    val repository = remember {
        NotificationsRepository(
            SupabaseNotificationsApi(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY, accessToken),
        ) { java.time.Instant.now().toString() }
    }
    var selected by rememberSaveable { mutableIntStateOf(0) }
    Scaffold(
        bottomBar = {
            NavigationBar {
                TAB_TITLES.forEachIndexed { index, title ->
                    NavigationBarItem(
                        selected = selected == index,
                        onClick = { selected = index },
                        icon = {},
                        label = { Text(title) },
                    )
                }
            }
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            when (selected) {
                0 -> NotificationsScreen(repository, BuildConfig.WEB_URL)
                SUMMARY_TAB -> {
                    TextButton(onClick = onSignOut) { Text("ログアウト") }
                    // 空の画面（見出しだけ）
                    Text(TAB_TITLES[selected], style = MaterialTheme.typography.headlineMedium)
                }
                else -> Text(TAB_TITLES[selected], style = MaterialTheme.typography.headlineMedium)
            }
        }
    }
}
