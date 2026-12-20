package jp.smallcap.review.notifications

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import jp.smallcap.review.Config
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsScreen(
    repository: NotificationsRepository,
    webUrl: String,
    onOpenHypothesis: (String) -> Unit = {},
) {
    var items by remember { mutableStateOf<List<NotificationItem>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    var loaded by remember { mutableStateOf(false) }
    var filter by remember { mutableStateOf(NotificationFilter.ALL) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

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

    val unread = NotificationsRepository.unreadCount(items)
    val visible = NotificationsRepository.filter(items, filter)
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text("未読 $unread 件", style = MaterialTheme.typography.titleMedium)
            TextButton(onClick = { write { repository.markAllRead(items) } }, enabled = unread > 0) {
                Text("すべて既読にする")
            }
        }
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = filter == NotificationFilter.ALL,
                onClick = { filter = NotificationFilter.ALL },
                label = { Text("すべて") },
            )
            FilterChip(
                selected = filter == NotificationFilter.CATALYST,
                onClick = { filter = NotificationFilter.CATALYST },
                label = { Text("カタリスト") },
            )
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(16.dp)) }
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { scope.launch { reload() } },
            modifier = Modifier.fillMaxSize(),
        ) {
            if (visible.isEmpty() && error == null && loaded) {
                Text(NotificationsRepository.emptyMessage(filter), modifier = Modifier.padding(16.dp))
            }
            LazyColumn(Modifier.fillMaxSize()) {
                items(visible, key = { it.id }) { n ->
                    val weight = if (n.isUnread) FontWeight.Bold else FontWeight.Normal
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .clickable {
                                write { repository.markRead(items, n.id) }
                                val hid = n.hypothesisId
                                if (hid != null) {
                                    onOpenHypothesis(hid)
                                    return@clickable
                                }
                                val url = n.code?.let { Config.webUrl(webUrl, "/stocks/$it") }
                                if (url != null) {
                                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                                }
                            }
                            .padding(16.dp),
                    ) {
                        Text(n.title, fontWeight = weight, style = MaterialTheme.typography.titleSmall)
                        n.body?.let { Text(it, fontWeight = weight) }
                        Text(
                            NotificationsRepository.metaLine(n),
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                    HorizontalDivider()
                }
            }
        }
    }
}
