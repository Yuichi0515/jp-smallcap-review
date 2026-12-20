package jp.smallcap.review.candidates

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import jp.smallcap.review.Config
import jp.smallcap.review.holdings.NO_VALUE

@Composable
fun CandidatesScreen(viewModel: CandidatesViewModel, onOpen: (String) -> Unit) {
    val state by viewModel.state.collectAsState()
    val result = state.result
    Column(Modifier.fillMaxSize()) {
        Row {
            Strategy.entries.forEach { s ->
                TextButton(onClick = { viewModel.load(s) }) {
                    Text(s.label, fontWeight = if (s == state.strategy) FontWeight.Bold else FontWeight.Normal)
                }
            }
        }
        state.error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(16.dp)) }
        if (state.loading) Text("読み込み中…", modifier = Modifier.padding(16.dp))
        if (result != null) {
            Text("最新の実行日: ${result.runDate ?: "未実行"}", modifier = Modifier.padding(horizontal = 16.dp))
            if (result.rows.isEmpty()) Text(CANDIDATES_EMPTY, modifier = Modifier.padding(16.dp))
            LazyColumn(Modifier.fillMaxSize()) {
                items(result.rows.size, key = { "${result.rows[it].code}-$it" }) { i ->
                    val r = result.rows[i]
                    Column(Modifier.fillMaxWidth().clickable { onOpen(r.code) }.padding(16.dp)) {
                        Text("${formatRank(r.rank)}位 ${r.code} ${r.name ?: NO_VALUE}", fontWeight = FontWeight.Bold)
                        Text("スコア ${formatScore(r.score)}")
                    }
                    HorizontalDivider()
                }
            }
        }
    }
}

/** 候補の詳細（閲覧のみ）。端末の戻る操作は MainActivity の BackHandler で onBack と同じ動きにする */
@Composable
fun CandidateDetailScreen(row: CandidateRow?, webUrl: String, onBack: () -> Unit) {
    val context = LocalContext.current
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row {
            TextButton(onClick = onBack) { Text("戻る") }
            if (row != null) {
                TextButton(
                    onClick = {
                        Config.webUrl(webUrl, "/stocks/${Uri.encode(row.code)}")?.let {
                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it)))
                        }
                    },
                ) { Text("Web で開く") }
            }
        }
        Text("候補", style = MaterialTheme.typography.titleLarge)
        if (row == null) {
            Text(CANDIDATES_LOAD_ERROR, color = MaterialTheme.colorScheme.error)
            return@Column
        }
        detailLines(row).forEach { (label, value) ->
            Text(label, fontWeight = FontWeight.Bold)
            Text(value)
        }
    }
}

/** 詳細に出す項目（Web の候補の表と同じ） */
fun detailLines(r: CandidateRow): List<Pair<String, String>> =
    listOf(
        "順位" to formatRank(r.rank),
        "銘柄コード" to r.code,
        "銘柄名" to (r.name ?: NO_VALUE),
        "スコア" to formatScore(r.score),
        "時価総額" to formatYenJa(r.marketCap),
        "20日平均売買代金" to formatYenJa(r.avgTurnover20d),
        "清原流の判定" to (r.kiyoharaLevel ?: NO_VALUE),
        "市場の体温" to (r.temperature ?: NO_VALUE),
        "選定理由" to formatReasons(r.reasons),
    )
