package jp.smallcap.review.candidates

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import jp.smallcap.review.Config
import jp.smallcap.review.holdings.NO_VALUE
import jp.smallcap.review.holdings.stockLabel
import jp.smallcap.review.ui.AppColors
import jp.smallcap.review.ui.AppIcons
import jp.smallcap.review.ui.Note

/** 候補の一覧。戦略を選ぶと、その戦略の候補に変わる */
@Composable
fun CandidatesScreen(viewModel: CandidatesViewModel, targets: List<TargetCompany>, onAnalyze: (String) -> Unit, onOpen: (String) -> Unit) {
    val state by viewModel.state.collectAsState()
    CandidatesList(state, targets, viewModel::load, onAnalyze, onOpen)
}

@Composable
fun CandidatesList(
    state: CandidatesState,
    targets: List<TargetCompany>,
    onSelect: (Strategy) -> Unit,
    onAnalyze: (String) -> Unit,
    onOpen: (String) -> Unit,
) {
    val rows = state.result?.rows.orEmpty()
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp, 20.dp)) {
        item {
            Text("候補", style = MaterialTheme.typography.headlineMedium)
            if (targets.isNotEmpty()) TargetBox(targets, onAnalyze)
            StrategyTabs(state.strategy, onSelect)
            state.error?.let { Text(it, color = AppColors.loss) }
            if (state.loading) Text("読み込み中…")
            if (state.result != null) {
                Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                    Text(if (rows.isEmpty()) CANDIDATES_EMPTY else "候補 ${rows.size} 件", style = MaterialTheme.typography.titleLarge)
                    state.result.runDate?.let { Note("$it の選定") }
                }
            }
        }
        items(rows.size, key = { "${rows[it].code}-$it" }) { i ->
            CandidateItem(rows[i]) { onOpen(rows[i].code) }
            HorizontalDivider(color = AppColors.line)
        }
    }
}

/** 今日分析する会社。押すと onAnalyze に銘柄コードを渡す */
@Composable
private fun TargetBox(targets: List<TargetCompany>, onOpen: (String) -> Unit) {
    Column(Modifier.padding(top = 14.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(AppColors.tint).padding(16.dp, 12.dp)) {
        Text("今日分析する会社 ${targets.size} 社", style = MaterialTheme.typography.titleLarge)
        targets.forEachIndexed { i, t ->
            if (i > 0) HorizontalDivider(color = AppColors.line)
            Row(Modifier.fillMaxWidth().clickable { onOpen(t.code) }.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(t.name, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall)
                Note(t.reason, Modifier.padding(end = 8.dp))
                Icon(AppIcons.next, contentDescription = null, Modifier.size(20.dp))
            }
        }
    }
}

/** 戦略の切り替え。選んでいるものだけ白くする */
@Composable
private fun StrategyTabs(selected: Strategy, onSelect: (Strategy) -> Unit) {
    val shape = RoundedCornerShape(10.dp)
    Row(Modifier.padding(vertical = 14.dp).fillMaxWidth().clip(shape).background(AppColors.tint).padding(4.dp)) {
        Strategy.entries.forEach { s ->
            val on = s == selected
            Text(
                s.label,
                Modifier.weight(1f).clip(shape).background(if (on) Color.White else Color.Transparent)
                    .selectable(on, role = Role.Tab) { onSelect(s) }.padding(vertical = 12.dp),
                color = if (on) AppColors.accent else AppColors.sub,
                fontWeight = if (on) FontWeight.Bold else FontWeight.Normal,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/** 候補の 1 社。スコアは 100 点までの棒でも見せる */
@Composable
private fun CandidateItem(r: CandidateRow, onOpen: () -> Unit) {
    val reasons = splitReasons(r.reasons)
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(vertical = 14.dp)) {
        Text(formatRank(r.rank), Modifier.width(28.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stockLabel(r.name, r.code), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                val score = ((r.score ?: 0.0) / 100).coerceIn(0.0, 1.0).toFloat()
                Box(Modifier.width(96.dp).height(6.dp).clip(CircleShape).background(AppColors.line)) {
                    Box(Modifier.fillMaxWidth(score).fillMaxHeight().clip(CircleShape).background(AppColors.accent))
                }
                Text(formatScore(r.score), Modifier.width(48.dp), textAlign = TextAlign.End, style = MaterialTheme.typography.titleSmall)
            }
            Note(r.code)
            if (reasons.plus.isNotEmpty()) Text(reasons.plus, style = MaterialTheme.typography.bodySmall)
            if (reasons.minus.isNotEmpty()) Note(reasons.minus, color = AppColors.loss)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Note("時価総額 ${formatYenJa(r.marketCap)}、売買代金 ${formatYenJa(r.avgTurnover20d)}")
                if (r.temperature == "過熱") Note("過熱", Modifier.padding(start = 8.dp).background(AppColors.cautionTint).padding(horizontal = 6.dp), AppColors.caution)
            }
        }
    }
}

/** 候補の詳細（閲覧のみ）。端末の戻る操作は MainActivity の BackHandler で onBack と同じ動きにする */
@Composable
fun CandidateDetailScreen(row: CandidateRow?, webUrl: String, onBack: () -> Unit, strategy: Strategy = Strategy.KIYOHARA) {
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
        detailLines(row, strategy).forEach { (label, value) ->
            Text(label, fontWeight = FontWeight.Bold)
            Text(value)
        }
    }
}

/** 詳細に出す項目（Web の候補の表と同じ） */
fun detailLines(r: CandidateRow, strategy: Strategy = Strategy.KIYOHARA):List<Pair<String, String>> =
    listOf(
        "順位" to formatRank(r.rank),
        "銘柄コード" to r.code,
        "銘柄名" to (r.name ?: NO_VALUE),
        "スコア" to formatScore(r.score),
        "時価総額" to formatYenJa(r.marketCap),
        "20日平均売買代金" to formatYenJa(r.avgTurnover20d),
        "清原流の判定" to (r.kiyoharaLevel ?: NO_VALUE),
        "市場の体温" to (r.temperature ?: NO_VALUE),
        "選定理由" to formatReasonsFor(strategy, r.reasons),
    )
