package jp.smallcap.review.hypotheses

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import jp.smallcap.review.Config
import jp.smallcap.review.holdings.NO_VALUE
import jp.smallcap.review.holdings.formatYen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** 仮説の詳細（閲覧のみ）。端末の戻る操作は MainActivity の BackHandler で onBack と同じ動きにする */
@Composable
fun HypothesisDetailScreen(api: HypothesisApi, id: String, webUrl: String, onBack: () -> Unit) {
    var detail by remember(id) { mutableStateOf<HypothesisDetail?>(null) }
    var error by remember(id) { mutableStateOf<String?>(null) }
    val context = LocalContext.current

    LaunchedEffect(id) {
        val r = withContext(Dispatchers.IO) { loadHypothesisDetail(api, id) }
        r.onSuccess { detail = it }
        r.onFailure { error = HYPOTHESIS_LOAD_ERROR }
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Row {
            TextButton(onClick = onBack) { Text("戻る") }
            TextButton(
                onClick = {
                    Config.webUrl(webUrl, "/hypotheses/$id")?.let {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it)))
                    }
                },
            ) { Text("Web で開く") }
        }
        Text("仮説", style = MaterialTheme.typography.titleLarge)
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        val d = detail
        if (d == null) {
            if (error == null) Text("読み込み中…")
            return@Column
        }
        Text("銘柄", fontWeight = FontWeight.Bold)
        Text("${d.name ?: NO_VALUE}（${d.code}）")
        Text("状態", fontWeight = FontWeight.Bold)
        Text(hypothesisStatusLabel(d.status))
        Text("作成日", fontWeight = FontWeight.Bold)
        Text(d.createdDate)
        Text("本文", fontWeight = FontWeight.Bold)
        Text(d.body)
        HorizontalDivider(Modifier.padding(vertical = 8.dp))
        Text("計画", style = MaterialTheme.typography.titleMedium)
        if (d.plans.isEmpty()) Text("計画はありません")
        d.plans.forEach { p ->
            Text("状態 ${planStatusLabel(p.status)}")
            Text("取得価格 ${formatYen(p.entryPrice)} ・ 損切り率 ${formatStopLossPct(p.stopLossPct)}")
            Text("目標価格 ${formatYen(p.targetPrice)} ・ 予算 ${formatYen(p.budgetJpy)}")
        }
    }
}
