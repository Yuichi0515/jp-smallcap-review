package jp.smallcap.review.stocks

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import jp.smallcap.review.RestReader
import jp.smallcap.review.holdings.PlanRow
import jp.smallcap.review.holdings.formatPrice
import jp.smallcap.review.holdings.holdingStatus
import jp.smallcap.review.ui.AppColors
import jp.smallcap.review.ui.Note
import jp.smallcap.review.ui.PriceChart
import jp.smallcap.review.ui.PriceRuler
import jp.smallcap.review.ui.ProfitText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** 銘柄の画面から開く所 */
class StockActions(val onBack: () -> Unit, val onHypothesis: (String) -> Unit, val onWeb: (String) -> Unit)

/** 銘柄の画面。plan は、保有か監視の計画があるときだけ渡す */
@Composable
fun StockScreen(rest: RestReader, code: String, plan: PlanRow?, actions: StockActions) {
    var result by remember(code) { mutableStateOf<Result<StockDetail>?>(null) }
    LaunchedEffect(code) { result = withContext(Dispatchers.IO) { loadStock(rest, code) } }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.spacedBy(16.dp)) {
        TextButton(onClick = actions.onBack) { Text("戻る") }
        val r = result
        when {
            r == null -> Text("読み込み中…")
            r.isFailure -> Text(STOCK_LOAD_ERROR, color = AppColors.loss)
            else -> StockBody(r.getOrThrow(), plan, actions)
        }
    }
}

@Composable
fun StockBody(d: StockDetail, plan: PlanRow?, actions: StockActions) {
    val type = MaterialTheme.typography
    val held = plan?.holding == true
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
        Column(Modifier.weight(1f)) {
            Note("${d.code}、${d.market}")
            Text(d.name, style = type.headlineMedium)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(formatPrice(d.closes.lastOrNull()), style = type.headlineMedium)
            Note(d.lastDate?.let { "$it の終値" } ?: "株価がありません")
        }
    }
    val analyze = { actions.onWeb("/stocks/${d.code}#analysis") }
    // 持っていない会社は、次の作業（分析）を先に出す。持っている会社は、今の様子を先に出す
    if (!held) Button(analyze, Modifier.fillMaxWidth()) { Text("Web を開いて分析する") }
    if (plan != null) PlanSummary(plan, actions)
    Column {
        PriceChart(d.closes, plan?.entry?.takeIf { held }, 140.dp)
        if (d.closes.size > 1) {
            Note("直近 ${d.closes.size} 営業日の終値${if (held && plan?.entry != null) "、点線は購入株価" else ""}")
            Note("最安 ${formatPrice(d.closes.min())}、最高 ${formatPrice(d.closes.max())}")
        }
    }
    if (d.numbers.isNotEmpty()) {
        Text("まず見る数字", style = type.titleLarge)
        d.numbers.chunked(2).forEach { pair -> Row { pair.forEach { Number(it, Modifier.weight(1f)) } } }
    }
    Text("いちばん新しい分析", style = type.titleLarge)
    if (d.report == null) Text("まだありません。分析を保存すると、ここに結論が出ます。") else Report(d.report) { analyze() }
    OutlinedButton({ actions.onWeb("/stocks/${d.code}") }, Modifier.fillMaxWidth()) { Text("大株主などのくわしい情報を Web で見る") }
}

/** 計画の今の様子。損益は、保有しているときだけ出る */
@Composable
private fun PlanSummary(plan: PlanRow, actions: StockActions) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(holdingStatus(plan) ?: "", Modifier.weight(1f))
            ProfitText(plan, MaterialTheme.typography.titleLarge)
        }
        PriceRuler(plan, big = true)
        plan.hypothesisBody?.let {
            Text(if (plan.holding) "買った理由" else "有望だと考えた理由", color = AppColors.accent, style = MaterialTheme.typography.titleSmall)
            Text(it)
        }
        plan.hypothesisId?.let { id -> OutlinedButton({ actions.onHypothesis(id) }, Modifier.fillMaxWidth()) { Text("仮説と計画を見る") } }
        HorizontalDivider(color = AppColors.line)
    }
}

@Composable
private fun Number(n: KeyNumber, modifier: Modifier) {
    Column(modifier) {
        Note(n.label)
        Text(n.value, style = MaterialTheme.typography.titleLarge)
        if (n.note.isNotEmpty()) Note(n.note)
    }
}

@Composable
private fun Report(r: LatestReport, onOpen: () -> Unit) {
    Column {
        val badge = Modifier.clip(RoundedCornerShape(4.dp)).background(AppColors.tint).padding(horizontal = 8.dp, vertical = 2.dp)
        Text(r.verdict, badge, color = AppColors.accent, style = MaterialTheme.typography.titleSmall)
        Note("${r.date}、${r.framework}の視点")
        Text(r.body, maxLines = 6, overflow = TextOverflow.Ellipsis)
        TextButton(onClick = onOpen) { Text("全文と過去の分析を Web で読む") }
    }
}
