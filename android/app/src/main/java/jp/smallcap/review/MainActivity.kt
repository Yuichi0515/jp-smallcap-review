package jp.smallcap.review

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color as AndroidColor
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import jp.smallcap.review.hypotheses.HypothesisActions
import jp.smallcap.review.hypotheses.HypothesisDetailScreen
import jp.smallcap.review.hypotheses.SupabaseHypothesisApi
import jp.smallcap.review.hypotheses.planForHypothesis
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessaging
import jp.smallcap.review.push.PushConfig
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import jp.smallcap.review.candidates.CandidatesScreen
import jp.smallcap.review.candidates.CandidatesViewModel
import jp.smallcap.review.candidates.ManualCompaniesViewModel
import jp.smallcap.review.candidates.SupabaseCandidatesApi
import jp.smallcap.review.candidates.TargetCompany
import jp.smallcap.review.candidates.loadTargets
import jp.smallcap.review.holdings.HoldingsScreen
import jp.smallcap.review.holdings.HoldingsViewModel
import jp.smallcap.review.holdings.SupabaseHoldingsApi
import jp.smallcap.review.home.HomeScreen
import jp.smallcap.review.home.TaskTarget
import jp.smallcap.review.notifications.NotificationsRepository
import jp.smallcap.review.notifications.NotificationsScreen
import jp.smallcap.review.notifications.SupabaseNotificationsApi
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import io.github.jan.supabase.auth.auth
import jp.smallcap.review.stocks.StockActions
import jp.smallcap.review.stocks.StockScreen
import jp.smallcap.review.ui.AppColors
import jp.smallcap.review.ui.AppIcons
import jp.smallcap.review.ui.AppTheme

/** 下のタブ。並びは宣言の順 */
private enum class Tab(val title: String, val icon: ImageVector) {
    HOME("ホーム", AppIcons.home),
    HOLDINGS("保有", AppIcons.holdings),
    CANDIDATES("候補", AppIcons.candidates),
    NOTIFICATIONS("通知", AppIcons.notifications),
}

class MainActivity : ComponentActivity() {
    companion object {
        const val EXTRA_OPEN_NOTIFICATIONS = "open_notifications"

        /** 通知の data の名前。アプリが裏にいるときは、FCM がそのまま Intent に入れる */
        const val EXTRA_OPEN = "open"

        /** EXTRA_OPEN の値と、開く Web の画面 */
        private val WEB_SCREENS = mapOf("reviews" to "/reviews", "proposals" to "/proposals")
    }

    // ログインと読み込みで同じクライアント（同じセッション）を使う
    private val supabase by lazy { (application as SmallcapApp).supabase }

    // 通知のタップで開かれるたびに増やし、「通知」タブへ切り替える合図にする
    private val openNotificationsSignal = mutableIntStateOf(0)

    private val authViewModel: AuthViewModel by viewModels {
        object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T {
                return AuthViewModel(supabase?.let { SupabaseAuthRepository(it) }) as T
            }
        }
    }

    private val summaryViewModel: SummaryViewModel by viewModels {
        object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T {
                // 設定が無いときは読み込みで失敗させ、画面にエラーを出す
                val repo =
                    supabase?.let { SupabaseSummaryRepository(it) }
                        ?: object : SummaryRepository {
                            override suspend fun load(): SummaryData = error("設定がありません")
                        }
                return SummaryViewModel(repo) as T
            }
        }
    }

    /** 振り返りや改善提案の依頼の通知から開かれたら、Web の画面を開く */
    private fun openWebIfAsked(intent: Intent) {
        val path = WEB_SCREENS[intent.getStringExtra(EXTRA_OPEN)] ?: return
        Config.webUrl(BuildConfig.WEB_URL, path)?.let { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it))) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.getBooleanExtra(EXTRA_OPEN_NOTIFICATIONS, false)) openNotificationsSignal.intValue++
        openWebIfAsked(intent)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // 画面の回転などで作り直されたときは、もう一度は開かない
        if (savedInstanceState == null) openWebIfAsked(intent)
        // 画面はいつも白いので、時計や電池の文字は端末の設定によらず濃い色にする
        val bar = SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
        enableEdgeToEdge(bar, bar)
        setContent {
            AppTheme {
                val state by authViewModel.state.collectAsState()
                when {
                    state.checking -> Unit
                    state.loggedIn -> {
                        val banner = rememberPushBanner((application as SmallcapApp).pushConfigured)
                        App(
                            onSignOut = authViewModel::signOut,
                            // RLS で自分の通知だけを読むため、ログイン中のトークンを渡す
                            accessToken = { supabase?.auth?.currentAccessTokenOrNull() },
                            banner = banner,
                            openNotificationsSignal = openNotificationsSignal.intValue,
                            summaryViewModel = summaryViewModel,
                        )
                    }
                    else -> LoginScreen(state, authViewModel.configError, authViewModel::signIn)
                }
            }
        }
    }
}

/**
 * ログイン後に、Android 13 以降では通知の許可を求め、FCM のトークンを devices に登録する。
 * 通知タブの上に出す案内（設定なし、許可なし）を返す。トークンはログに出さない
 */
@Composable
private fun rememberPushBanner(configured: Boolean): String? {
    val context = LocalContext.current
    var denied by remember { mutableStateOf(false) }
    val launcher =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            denied = !granted
        }
    LaunchedEffect(configured) {
        if (!configured) return@LaunchedEffect
        if (Build.VERSION.SDK_INT >= 33) {
            val granted =
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                    PackageManager.PERMISSION_GRANTED
            if (!granted) launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        val registrar = (context.applicationContext as SmallcapApp).deviceRegistrar() ?: return@LaunchedEffect
        FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
            CoroutineScope(Dispatchers.IO).launch { registrar.register(token) }
        }
    }
    return PushConfig.banner(configured, denied)
}

@Composable
fun App(
    onSignOut: () -> Unit = {},
    accessToken: () -> String? = { null },
    banner: String? = null,
    openNotificationsSignal: Int = 0,
    summaryViewModel: SummaryViewModel? = null,
) {
    val repository = remember {
        NotificationsRepository(
            SupabaseNotificationsApi(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY, accessToken),
        ) { java.time.Instant.now().toString() }
    }
    // 保有・監視もログイン中のトークンで読む（公開用の鍵だけだと RLS で 0 件になる）
    val holdingsViewModel = remember {
        HoldingsViewModel(SupabaseHoldingsApi(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY, accessToken))
    }
    val hypothesisApi = remember {
        SupabaseHypothesisApi(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY, accessToken)
    }
    val candidatesViewModel = remember {
        CandidatesViewModel(SupabaseCandidatesApi(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY, accessToken))
    }
    val rest = remember { SupabaseRest(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY, accessToken) }
    val manualViewModel = remember { ManualCompaniesViewModel(rest, rest) }
    // 今日分析する会社。読めなくても、ほかの画面は止めない
    val targets by produceState(emptyList<TargetCompany>()) {
        val today = LocalDate.now(ZoneId.of("Asia/Tokyo"))
        value = withContext(Dispatchers.IO) { runCatching { loadTargets(rest, today) }.getOrDefault(emptyList()) }
    }
    var selected by rememberSaveable { mutableStateOf(Tab.HOME) }
    // アプリ内で開いている仮説の id（null なら一覧）。戻ると元のタブの一覧に戻る
    var hypothesisId by rememberSaveable { mutableStateOf<String?>(null) }
    BackHandler(enabled = hypothesisId != null) { hypothesisId = null }
    // アプリ内で開いている銘柄のコード（null なら一覧）。銘柄から仮説を開いたときは、戻ると銘柄に戻る
    var stockCode by rememberSaveable { mutableStateOf<String?>(null) }
    BackHandler(enabled = stockCode != null && hypothesisId == null) { stockCode = null }
    val context = LocalContext.current

    fun openWeb(path: String) {
        Config.webUrl(BuildConfig.WEB_URL, path)?.let { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it))) }
    }

    /** 仮説があれば仮説を、無ければ銘柄を開く */
    fun openTask(target: TaskTarget) {
        when (target) {
            TaskTarget.Candidates -> selected = Tab.CANDIDATES
            TaskTarget.Notifications -> selected = Tab.NOTIFICATIONS
            is TaskTarget.Holding -> {
                hypothesisId = target.row.hypothesisId
                if (target.row.hypothesisId == null) stockCode = target.row.code
            }
        }
    }
    // 通知をタップして開かれたら「通知」タブを出す
    LaunchedEffect(openNotificationsSignal) { if (openNotificationsSignal > 0) selected = Tab.NOTIFICATIONS }
    Scaffold(
        bottomBar = {
            NavigationBar {
                Tab.entries.forEach { tab ->
                    NavigationBarItem(
                        selected = selected == tab,
                        // 銘柄や仮説を開いたままタブを押したら、そのタブの一覧を出す
                        onClick = {
                            selected = tab
                            hypothesisId = null
                            stockCode = null
                        },
                        icon = { Icon(tab.icon, contentDescription = null) },
                        label = { Text(tab.title) },
                        colors = NavigationBarItemDefaults.colors(selectedTextColor = AppColors.accent),
                    )
                }
            }
        },
    ) { padding ->
        val holdings by holdingsViewModel.state.collectAsState()
        val openId = hypothesisId
        if (openId != null) {
            Column(Modifier.fillMaxSize().padding(padding)) {
                val openStock = { code: String ->
                    stockCode = code
                    hypothesisId = null
                }
                val actions = HypothesisActions({ hypothesisId = null }, openStock, ::openWeb)
                HypothesisDetailScreen(hypothesisApi, rest, openId, planForHypothesis(holdings.data, openId), actions)
            }
            return@Scaffold
        }
        val openCode = stockCode
        if (openCode != null) {
            val plan = holdings.data?.let { it.holding + it.watching }?.firstOrNull { it.code == openCode }
            Column(Modifier.fillMaxSize().padding(padding)) {
                StockScreen(rest, openCode, plan, StockActions({ stockCode = null }, { hypothesisId = it }, ::openWeb))
            }
            return@Scaffold
        }
        Column(Modifier.fillMaxSize().padding(padding)) {
            when (selected) {
                Tab.NOTIFICATIONS -> {
                    if (banner != null) Text(banner, color = MaterialTheme.colorScheme.error)
                    NotificationsScreen(repository, { stockCode = it }, ::openWeb) { hypothesisId = it }
                }
                Tab.HOME -> {
                    val summary = summaryViewModel?.state?.collectAsState()?.value?.ui
                    // ホームを出すたびに未読を数え直す。読めないときは 0 件として扱う
                    val unread by produceState(0) {
                        val items = withContext(Dispatchers.IO) { repository.load() }.getOrDefault(emptyList())
                        value = NotificationsRepository.unreadCount(items)
                    }
                    HomeScreen(holdings, targets, unread, summary, ::openTask, holdingsViewModel::load, onSignOut)
                }
                Tab.HOLDINGS -> HoldingsScreen(holdingsViewModel) { openTask(TaskTarget.Holding(it)) }
                Tab.CANDIDATES -> CandidatesScreen(candidatesViewModel, manualViewModel, targets) { stockCode = it }
            }
        }
    }
}
