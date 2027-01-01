package jp.smallcap.review.notifications

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import jp.smallcap.review.ui.AppColors
import jp.smallcap.review.ui.Note
import jp.smallcap.review.ui.SegmentTabs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsScreen(
    repository: NotificationsRepository,
    onOpenStock: (String) -> Unit = {},
    onOpenWeb: (String) -> Unit = {},
    onOpenHypothesis: (String) -> Unit = {},
) {
    var items by remember { mutableStateOf<List<NotificationItem>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    var loaded by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    suspend fun reload() {
        refreshing = true
        val result = withContext(Dispatchers.IO) { repository.load() }
        result.onSuccess {
            items = it
            error = null
        }
        result.onFailure {
            // 原因の切り分け用に、HTTP の状態（例: HTTP 400）があれば添える
            val detail = it.cause?.message?.takeIf { m -> m.startsWith("HTTP ") }
            error = if (detail == null) NotificationsRepository.LOAD_ERROR else "${NotificationsRepository.LOAD_ERROR}（$detail）"
        }
        loaded = true
        refreshing = false
    }

    fun write(block: () -> List<NotificationItem>) {
        scope.launch {
            try {
                items = withContext(Dispatchers.IO) { block() }
            } catch (e: Exception) {
                error = "既読にできませんでした"
            }
        }
    }

    LaunchedEffect(Unit) { reload() }

    PullToRefreshBox(isRefreshing = refreshing, onRefresh = { scope.launch { reload() } }, modifier = Modifier.fillMaxSize()) {
        NotificationsList(items, error, loaded, { write { repository.markAllRead(items) } }) { n ->
            write { repository.markRead(items, n.id) }
            val hid = n.hypothesisId
            val webPath = NotificationsRepository.requestPath(n.type)
            when {
                webPath != null -> onOpenWeb(webPath)
                hid != null -> onOpenHypothesis(hid)
                else -> n.code?.let(onOpenStock)
            }
        }
    }
}

/** 通知の一覧。未読は印と太字で分かるようにする */
@Composable
fun NotificationsList(
    items: List<NotificationItem>,
    error: String?,
    loaded: Boolean,
    onReadAll: () -> Unit,
    onOpen: (NotificationItem) -> Unit,
) {
    var filter by remember { mutableStateOf(NotificationFilter.ALL) }
    val unread = NotificationsRepository.unreadCount(items)
    val visible = NotificationsRepository.filter(items, filter)
    val type = MaterialTheme.typography
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp, 20.dp)) {
        item {
            Text("通知", style = type.headlineMedium)
            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                Text("未読 $unread 件", style = type.titleLarge)
                TextButton(onClick = onReadAll, enabled = unread > 0) { Text("すべて既読にする") }
            }
            SegmentTabs(listOf(NotificationFilter.ALL to "すべて", NotificationFilter.CATALYST to "カタリスト"), filter) { filter = it }
            error?.let { Text(it, color = AppColors.loss) }
            if (visible.isEmpty() && error == null) Text(if (loaded) NotificationsRepository.emptyMessage(filter) else "読み込み中…")
        }
        items(visible, key = { it.id }) { n ->
            Row(Modifier.fillMaxWidth().clickable { onOpen(n) }.padding(vertical = 14.dp)) {
                val dot = Modifier.padding(top = 8.dp, end = 12.dp).size(8.dp).clip(CircleShape)
                Box(if (n.isUnread) dot.background(AppColors.accent).semantics { contentDescription = "未読" } else dot)
                Column(Modifier.weight(1f)) {
                    Text(n.title, fontWeight = if (n.isUnread) FontWeight.Bold else FontWeight.Normal, style = type.titleMedium)
                    n.body?.let { Text(it) }
                    Note(NotificationsRepository.metaLine(n))
                }
            }
            HorizontalDivider(color = AppColors.line)
        }
    }
}
