package jp.smallcap.review.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import jp.smallcap.review.holdings.PlanRow
import jp.smallcap.review.holdings.chartLine
import jp.smallcap.review.holdings.formatPrice
import jp.smallcap.review.holdings.rulerPositions
import jp.smallcap.review.signedPct
import jp.smallcap.review.signedYen

/** 補足の文字 */
@Composable
fun Note(text: String, modifier: Modifier = Modifier, color: Color = AppColors.sub) =
    Text(text, modifier, color = color, style = MaterialTheme.typography.bodySmall)

/** 損益の額と率。利益は緑、損失は赤。計算できないときと、まだ買っていないときは出さない */
@Composable
fun ProfitText(row: PlanRow, style: TextStyle, modifier: Modifier = Modifier) {
    val yen = row.profit.yen?.takeIf { row.holding } ?: return
    val color = if (yen < 0) AppColors.loss else AppColors.gain
    Column(modifier, horizontalAlignment = Alignment.End) {
        Text(signedYen(yen).replace(" ", ""), color = color, style = style)
        Note(signedPct(row.profit.rate), color = color)
    }
}

/** 直近の終値（古い順）の折れ線。購入株価があれば点線で出す */
@Composable
fun PriceChart(closes: List<Double>, entry: Double?, height: Dp, modifier: Modifier = Modifier) {
    val line = chartLine(closes, entry)
    if (line == null) {
        Note("株価の記録がまだありません", modifier)
        return
    }
    Canvas(modifier.fillMaxWidth().height(height).semantics { contentDescription = "直近 ${closes.size} 営業日の終値" }) {
        line.entryY?.let {
            val dash = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx()))
            drawLine(AppColors.sub, Offset(0f, it * size.height), Offset(size.width, it * size.height), 1.dp.toPx(), pathEffect = dash)
        }
        val path = Path()
        line.ys.forEachIndexed { i, y ->
            val x = size.width * i / (line.ys.size - 1)
            if (i == 0) path.moveTo(x, y * size.height) else path.lineTo(x, y * size.height)
        }
        drawPath(path, AppColors.accent, style = Stroke(2.dp.toPx(), join = StrokeJoin.Round))
    }
}

/** 幅の中の位置（0〜1）に文字を置く。端に近いときもはみ出さない */
private fun at(position: Float) = BiasAlignment(position * 2 - 1, 0f)

/** 損切りから目標までの間で、現在値がどこにあるかを示す */
@Composable
fun PriceRuler(row: PlanRow, modifier: Modifier = Modifier, big: Boolean = false) {
    val stop = row.stop
    val entry = row.entry
    val close = row.close
    val pos = if (stop != null && entry != null && close != null) rulerPositions(stop, entry, close, row.target) else null
    if (stop == null || entry == null || close == null || pos == null) {
        Note("購入株価か現在値が無いため、位置を出せません", modifier)
        return
    }
    val color = if (close < entry) AppColors.loss else AppColors.gain
    val type = MaterialTheme.typography
    Column(modifier.fillMaxWidth()) {
        Box(Modifier.fillMaxWidth()) {
            Text(formatPrice(close), Modifier.align(at(pos.close)), style = if (big) type.titleLarge else type.titleSmall)
        }
        Canvas(Modifier.fillMaxWidth().height(if (big) 20.dp else 16.dp)) {
            val r = size.height / 2
            fun x(p: Float) = r + (size.width - 2 * r) * p
            val thick = r * 0.7f
            drawLine(AppColors.line, Offset(thick / 2, r), Offset(size.width - thick / 2, r), thick, StrokeCap.Round)
            drawLine(color, Offset(x(pos.entry), r), Offset(x(pos.close), r), thick)
            drawLine(AppColors.ink, Offset(x(pos.entry), 0f), Offset(x(pos.entry), size.height), 2.dp.toPx())
            drawCircle(color, r, Offset(x(pos.close), r))
            drawCircle(Color.White, r * 0.45f, Offset(x(pos.close), r))
        }
        Box(Modifier.fillMaxWidth()) {
            Note("損切り ${formatPrice(Math.round(stop).toDouble())}", Modifier.align(at(0f)))
            // 購入株価の文字は印の下に置く。左右の文字と重ならない範囲に収める
            Note("${if (row.holding) "購入" else "購入予定"} ${formatPrice(entry)}", Modifier.align(at(pos.entry.coerceIn(0.4f, if (row.target == null) 0.45f else 0.6f))))
            Note(row.target?.let { "目標 ${formatPrice(it)}" } ?: "目標は未定", Modifier.align(at(1f)))
        }
    }
}
