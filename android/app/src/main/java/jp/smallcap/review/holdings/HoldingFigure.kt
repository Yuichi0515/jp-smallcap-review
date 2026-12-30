package jp.smallcap.review.holdings

import java.text.NumberFormat
import java.text.Normalizer
import java.util.Locale
import kotlin.math.roundToLong

/** 一覧に出す銘柄の呼び名（Web の stockLabel と同じ）。全角の英数字は半角にし、名前が無ければコードを返す */
fun stockLabel(name: String?, code: String): String =
    name?.let { Normalizer.normalize(it, Normalizer.Form.NFKC).trim() }?.ifEmpty { null } ?: code

/** 株価。小数は 2 桁まで。null は「-」。例: 1,234.5円 */
fun formatPrice(v: Double?): String =
    if (v == null) NO_VALUE else NumberFormat.getNumberInstance(Locale.JAPAN).apply { maximumFractionDigits = 2 }.format(v) + "円"

/** 株数と、最新の終値で見た損益（Web の calcProfit と同じ）。計算できなければ null */
data class Profit(val qty: Double?, val yen: Double?, val rate: Double?)

fun calcProfit(entry: Double?, amount: Double?, close: Double?): Profit {
    if (entry == null || entry <= 0 || amount == null || amount <= 0) return Profit(null, null, null)
    val qty = (amount / entry * 1e6).roundToLong() / 1e6
    if (close == null || close <= 0) return Profit(qty, null, null)
    return Profit(qty, (close - entry) * qty, close / entry - 1)
}

/** 急ぎの順。損切り割れ、損切り接近、目標到達、その他 */
private fun urgency(h: PlanRow): Int =
    when (h.tone) {
        RowTone.RED -> if (h.close != null && h.stop != null && h.close < h.stop) 0 else 1
        RowTone.GREEN -> 2
        RowTone.NORMAL -> 3
    }

/** 急ぎの銘柄を上にする。同じ急ぎ度なら元の順のまま */
fun sortByUrgency(rows: List<PlanRow>): List<PlanRow> = rows.sortedBy(::urgency)

/** 銘柄の今の状態を短い文にする（Web の holdingStatus と同じ）。計算できなければ null */
fun holdingStatus(h: PlanRow): String? =
    when {
        h.stopDistance == null -> null
        urgency(h) == 0 -> "損切りラインを割っています"
        urgency(h) == 1 -> "損切りまで ${formatPct(h.stopDistance)}"
        urgency(h) == 2 -> "目標の ${formatPrice(h.target)}に届きました"
        else -> h.targetDistance?.let { "目標まで ${formatPct(it)}" }
    }

/** 損切りラインを 0、目標を 1 としたときの、購入株価と現在値の位置 */
data class RulerPositions(val entry: Float, val close: Float)

/** 目標が無ければ、購入株価と現在値の高い方より少し上を右端にする。範囲の外は端に寄せる。幅が作れなければ null */
fun rulerPositions(stop: Double, entry: Double, close: Double, target: Double?): RulerPositions? {
    val top = maxOf(entry, close)
    val right = target ?: (top + (top - stop) * 0.1)
    if (right <= stop) return null
    fun at(x: Double) = ((x - stop) / (right - stop)).coerceIn(0.0, 1.0).toFloat()
    return RulerPositions(at(entry), at(close))
}

/** 終値の線の高さ（上が 0、下が 1）と、購入株価の線の高さ */
data class ChartLine(val ys: List<Float>, val entryY: Float?)

/** 終値（古い順）から折れ線を作る。終値が 2 つ未満なら null */
fun chartLine(closes: List<Double>, entry: Double?): ChartLine? {
    if (closes.size < 2) return null
    val all = closes + listOfNotNull(entry)
    val min = all.min()
    val max = all.max()
    fun y(v: Double) = if (max == min) 0.5f else (0.94 - 0.88 * (v - min) / (max - min)).toFloat()
    return ChartLine(closes.map(::y), entry?.let(::y))
}
