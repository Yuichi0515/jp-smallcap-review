package jp.smallcap.review.holdings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import jp.smallcap.review.home.HoldingCard
import jp.smallcap.review.ui.AppColors
import jp.smallcap.review.ui.Note

/** 保有と監視の一覧。急ぎの銘柄を上に出す */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HoldingsScreen(viewModel: HoldingsViewModel, onOpen: (PlanRow) -> Unit) {
    val state by viewModel.state.collectAsState()
    PullToRefreshBox(state.loading, viewModel::load, Modifier.fillMaxSize()) { HoldingsList(state, onOpen) }
}

@Composable
fun HoldingsList(state: HoldingsState, onOpen: (PlanRow) -> Unit) {
    val data = state.data
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp, 20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        state.error?.let { item { Text(it, color = AppColors.loss) } }
        if (data != null) {
            if (data.holding.isEmpty() && data.watching.isEmpty()) item { Text(HOLDINGS_EMPTY) }
            section("保有", sortByUrgency(data.holding), onOpen)
            section("監視", sortByUrgency(data.watching), onOpen)
        }
    }
}

private fun LazyListScope.section(title: String, rows: List<PlanRow>, onOpen: (PlanRow) -> Unit) {
    if (rows.isEmpty()) return
    item(key = "h-$title") { Text("$title ${rows.size} 銘柄", style = MaterialTheme.typography.titleLarge) }
    items(rows.size, key = { "$title-${rows[it].code}-$it" }) { i -> HoldingCard(rows[i], { onOpen(rows[i]) }) { Metrics(rows[i]) } }
}

/** 仮説の状態と、清原流で見る数字 */
@Composable
private fun Metrics(r: PlanRow) {
    Note("仮説 ${r.hypothesis}、${formatNcRatio(r.ncRatio)}、${formatAdjustedPer(r.adjustedPer)}、${kiyoharaLabel(r.kiyohara)}")
    if (r.activist) Text("アクティビストが保有", color = AppColors.accent, style = MaterialTheme.typography.bodySmall)
}
