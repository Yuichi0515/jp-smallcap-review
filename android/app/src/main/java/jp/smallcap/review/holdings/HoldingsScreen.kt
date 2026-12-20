package jp.smallcap.review.holdings

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import jp.smallcap.review.Config

private val RED_BG = Color(0xFFFFE0E0)
private val GREEN_BG = Color(0xFFE0F5E0)

@Composable
fun HoldingsScreen(viewModel: HoldingsViewModel, webUrl: String, onOpenHypothesis: (String) -> Unit = {}) {
    val state by viewModel.state.collectAsState()
    val context = LocalContext.current
    val data = state.data
    Column(Modifier.fillMaxSize()) {
        state.error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(16.dp)) }
        if (state.loading) Text("読み込み中…", modifier = Modifier.padding(16.dp))
        if (data != null) {
            if (data.holding.isEmpty() && data.watching.isEmpty()) {
                Text(HOLDINGS_EMPTY, modifier = Modifier.padding(16.dp))
            }
            LazyColumn(Modifier.fillMaxSize()) {
                section("保有", data.holding, webUrl, onOpenHypothesis) { open(context, it) }
                section("監視", data.watching, webUrl, onOpenHypothesis) { open(context, it) }
            }
        }
    }
}

private fun open(context: Context, url: String) {
    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
}

private fun LazyListScope.section(title: String, rows: List<PlanRow>,
    webUrl: String,
    onOpenHypothesis: (String) -> Unit,
    onOpen: (String) -> Unit,
) {
    item(key = "h-$title") { Text(title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(16.dp)) }
    items(rows.size, key = { "$title-${rows[it].code}-$it" }) { i ->
        val r = rows[i]
        val bg = when (r.tone) { RowTone.RED -> RED_BG; RowTone.GREEN -> GREEN_BG; RowTone.NORMAL -> Color.Transparent }
        Column(
            Modifier.fillMaxWidth().background(bg)
                .clickable {
                    val hid = r.hypothesisId
                    if (hid != null) onOpenHypothesis(hid) else Config.webUrl(webUrl, "/stocks/${r.code}")?.let(onOpen)
                }.padding(16.dp),
        ) {
            Text("${r.code} ${r.name}", fontWeight = FontWeight.Bold)
            Text("現在値 ${formatYen(r.close)} ・ 損切りライン ${formatYen(r.stop)}")
            Text("損切りまで ${formatPct(r.stopDistance)} ・ 目標まで ${formatPct(r.targetDistance)}")
            Text("仮説 ${r.hypothesis}", style = MaterialTheme.typography.bodySmall)
            Text("${formatNcRatio(r.ncRatio)} ・ ${formatAdjustedPer(r.adjustedPer)}", style = MaterialTheme.typography.bodySmall)
            Text(kiyoharaLabel(r.kiyohara), style = MaterialTheme.typography.bodySmall)
            if (r.activist) Text("アクティビスト", style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Bold)
        }
        HorizontalDivider()
    }
}
