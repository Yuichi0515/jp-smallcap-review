package jp.smallcap.review.home

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import jp.smallcap.review.CAPITAL_JPY
import jp.smallcap.review.SummaryUi
import jp.smallcap.review.candidateText
import jp.smallcap.review.candidates.TargetCompany
import jp.smallcap.review.holdings.HoldingsState
import jp.smallcap.review.holdings.PlanRow
import jp.smallcap.review.holdings.RowTone
import jp.smallcap.review.holdings.holdingStatus
import jp.smallcap.review.holdings.sortByUrgency
import jp.smallcap.review.signedYen
import jp.smallcap.review.ui.AppColors
import jp.smallcap.review.ui.AppIcons
import jp.smallcap.review.ui.Note
import jp.smallcap.review.ui.PriceChart
import jp.smallcap.review.ui.PriceRuler
import jp.smallcap.review.ui.ProfitText
import jp.smallcap.review.yen

private val corner = RoundedCornerShape(12.dp)

/** ホーム。今日やることを上に、保有の様子をその下に出す */
@Composable
fun HomeScreen(
    state: HoldingsState,
    targets: List<TargetCompany>,
    unread: Int,
    summary: SummaryUi?,
    onOpen: (TaskTarget) -> Unit,
    onRetry: () -> Unit,
    onSignOut: () -> Unit,
) {
    Column(
        Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        val data = state.data
        when {
            state.error != null -> {
                Text(state.error, color = AppColors.loss)
                TextButton(onClick = onRetry) { Text("もう一度読み込む") }
            }
            data == null -> Text("読み込み中…")
            else -> {
                TaskBox(buildHomeTasks(data.holding, targets, unread), onOpen)
                Holdings(sortByUrgency(data.holding)) { onOpen(TaskTarget.Holding(it)) }
            }
        }
        if (summary != null) {
            Note(candidateText(summary.candidateCount, summary.runDate))
            Note("使っている資金は ${yen(summary.summary.totalCost)} / ${yen(CAPITAL_JPY.toDouble())}です。損益に手数料と税金は含みません。")
        }
        TextButton(onClick = onSignOut) { Text("ログアウト") }
    }
}

@Composable
private fun TaskBox(tasks: List<HomeTask>, onOpen: (TaskTarget) -> Unit) {
    Column(Modifier.fillMaxWidth().clip(corner).background(AppColors.tint).padding(horizontal = 16.dp, vertical = 14.dp)) {
        Text(if (tasks.isEmpty()) "今日やることはありません" else "今日やること ${tasks.size} つ", style = MaterialTheme.typography.titleLarge)
        tasks.forEachIndexed { i, t ->
            if (i > 0) HorizontalDivider(color = AppColors.line)
            Row(Modifier.fillMaxWidth().clickable { onOpen(t.target) }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(t.title, color = if (t.urgent) AppColors.loss else AppColors.ink, style = MaterialTheme.typography.titleSmall)
                    Note(t.detail)
                }
                Icon(AppIcons.next, contentDescription = null, Modifier.size(20.dp))
            }
        }
    }
}

@Composable
private fun Holdings(rows: List<PlanRow>, onOpen: (PlanRow) -> Unit) {
    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
        Text(if (rows.isEmpty()) "保有はありません" else "保有 ${rows.size} 銘柄", style = MaterialTheme.typography.titleLarge)
        if (rows.size > 1) Note("損益の合計 ${signedYen(rows.sumOf { it.profit.yen ?: 0.0 })}")
    }
    if (rows.size == 1) SingleHolding(rows[0]) { onOpen(rows[0]) } else rows.forEach { HoldingCard(it, { onOpen(it) }) }
}

@Composable
private fun NameAndStatus(row: PlanRow, modifier: Modifier = Modifier, big: Boolean = false) {
    Column(modifier) {
        Text(row.name, style = if (big) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.titleMedium)
        holdingStatus(row)?.let { Note(it, color = if (row.tone == RowTone.RED) AppColors.loss else AppColors.sub) }
    }
}

/** 保有が 1 銘柄のとき。グラフを大きく出し、買った理由も見せる */
@Composable
private fun SingleHolding(row: PlanRow, onOpen: () -> Unit) {
    Column(Modifier.fillMaxWidth().clickable(onClick = onOpen), Arrangement.spacedBy(12.dp)) {
        Row {
            NameAndStatus(row, Modifier.weight(1f), big = true)
            ProfitText(row, MaterialTheme.typography.headlineMedium)
        }
        PriceChart(row.history, row.entry, 140.dp)
        if (row.entry != null) Note("点線は購入株価")
        PriceRuler(row, big = true)
        row.hypothesisBody?.let {
            HorizontalDivider(color = AppColors.line)
            Text("買った理由", color = AppColors.accent, style = MaterialTheme.typography.titleSmall)
            Text(it)
        }
    }
}

/** 一覧の 1 銘柄。急ぎの銘柄は赤い下地にする。extra は、その下に足すもの */
@Composable
fun HoldingCard(row: PlanRow, onOpen: () -> Unit, extra: @Composable () -> Unit = {}) {
    val alert = row.tone == RowTone.RED
    val box = if (alert) Modifier.clip(corner).background(AppColors.lossTint) else Modifier
    Column(box.fillMaxWidth().clickable(onClick = onOpen).padding(if (alert) 12.dp else 0.dp), Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            NameAndStatus(row, Modifier.weight(1f))
            PriceChart(row.history, row.entry, 32.dp, Modifier.width(84.dp))
            ProfitText(row, MaterialTheme.typography.titleMedium, Modifier.width(104.dp))
        }
        PriceRuler(row)
        extra()
        if (!alert) HorizontalDivider(Modifier.padding(top = 8.dp), color = AppColors.line)
    }
}
