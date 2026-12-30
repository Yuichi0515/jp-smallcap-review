package jp.smallcap.review

import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToLong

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
