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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider

private val TAB_TITLES = listOf("通知", "サマリー", "保有")
private const val SUMMARY_TAB = 1

class MainActivity : ComponentActivity() {
    private val supabaseClient by lazy {
        createSupabaseClientOrNull(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY)
    }

    private val authViewModel: AuthViewModel by viewModels {
        object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T =
                AuthViewModel(supabaseClient?.let { SupabaseAuthRepository(it) }) as T
        }
    }

    private val summaryViewModel: SummaryViewModel by viewModels {
        object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T =
                SummaryViewModel(supabaseClient?.let { SupabaseSummaryRepository(it) }) as T
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                val state by authViewModel.state.collectAsState()
                when {
                    state.checking -> Unit
                    state.loggedIn -> {
                        val summary by summaryViewModel.state.collectAsState()
                        App(
                            summary = summary,
                            onRetrySummary = summaryViewModel::load,
                            onSignOut = authViewModel::signOut,
                        )
                    }
                    else -> LoginScreen(state, authViewModel.configError, authViewModel::signIn)
                }
            }
        }
    }
}

@Composable
fun App(
    summary: SummaryState = SummaryState(),
    onRetrySummary: () -> Unit = {},
    onSignOut: () -> Unit = {},
) {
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
            Text(TAB_TITLES[selected], style = MaterialTheme.typography.headlineMedium)
            if (selected == SUMMARY_TAB) {
                SummaryScreen(summary, onRetrySummary, onSignOut)
            }
        }
    }
}
