package jp.smallcap.review

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToLong

private val GAIN = Color(0xFF2E7D32)
private val LOSS = Color(0xFFC62828)

private fun grouped(v: Long): String = NumberFormat.getNumberInstance(Locale.JAPAN).format(v)

/** 円は四捨五入して桁区切りにする（12345.6 は「12,346 円」） */
fun yen(v: Double): String = grouped(v.roundToLong()) + " 円"

/** 損益の円。プラスは「+」、マイナスは「−」を付ける */
fun signedYen(v: Double): String {
    val n = v.roundToLong()
    return when {
        n > 0 -> "+" + grouped(n) + " 円"
        n < 0 -> "−" + grouped(-n) + " 円"
        else -> "0 円"
    }
}

/** 損益の %（小数 1 桁）。null は「-」 */
fun signedPct(v: Double?): String {
    if (v == null) return "-"
    val text = "%.1f".format(Locale.JAPAN, abs(v * 100))
    return when {
        text == "0.0" -> "0.0%"
        v > 0 -> "+$text%"
        else -> "−$text%"
    }
}

fun candidateText(count: Int, runDate: String?): String = "今日の新規候補 $count 件（${runDate ?: "実行日なし"}）"

/** 「サマリー」タブの中身。ログアウトはタブの上（MainActivity）に残す */
@Composable
fun SummaryScreen(state: SummaryState, onRetry: () -> Unit) {
    val context = LocalContext.current
    Column(
        Modifier.verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        val ui = state.ui
        when {
            state.loading -> Text("読み込み中…")
            ui == null -> {
                Text(state.error ?: SUMMARY_LOAD_ERROR)
                Button(onClick = onRetry) { Text("再読み込み") }
            }
            else -> SummaryBody(ui)
        }
        Button(
            onClick = {
                Config.webUrl(BuildConfig.WEB_URL, "/")?.let {
                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it)))
                }
            },
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Web で開く") }
    }
}

@Composable
private fun SummaryBody(ui: SummaryUi) {
    val s = ui.summary
    val pnlColor =
        when {
            s.totalPnl > 0 -> GAIN
            s.totalPnl < 0 -> LOSS
            else -> MaterialTheme.colorScheme.onSurface
        }
    Text("評価額の合計", style = MaterialTheme.typography.labelLarge)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(yen(s.totalValue), style = MaterialTheme.typography.headlineMedium)
        if (s.holdings.any { it.priceMissing }) Text("株価なし", color = LOSS)
    }
    Text(
        "損益 ${signedYen(s.totalPnl)}（${signedPct(s.totalPnlPct)}）",
        color = pnlColor,
        style = MaterialTheme.typography.titleMedium,
    )
    Text("使っている額 ${grouped(s.totalCost.roundToLong())} / ${grouped(CAPITAL_JPY.toLong())} 円")
    Text("保有銘柄数 ${s.holdings.size} / $MAX_POSITIONS")
    Text("要対応", style = MaterialTheme.typography.titleMedium)
    if (ui.alerts.isEmpty()) {
        Text("対応が必要な保有はありません")
    } else {
        ui.alerts.forEach { a ->
            Text("${a.kind.label}: ${a.code}（終値 ${yen(a.close)}、損切りライン ${yen(a.stop)}）")
        }
    }
    Text(candidateText(ui.candidateCount, ui.runDate), style = MaterialTheme.typography.titleMedium)
}
