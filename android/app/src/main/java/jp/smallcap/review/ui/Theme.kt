package jp.smallcap.review.ui

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import jp.smallcap.review.R

/** 画面の色。Web の globals.css と同じ値。ここ以外で色を決めない */
object AppColors {
    /** 押せる所、選んでいる所、株価の線 */
    val accent = Color(0xFF6B2FA0)

    /** 今日やること、次の作業、タブや印の下地 */
    val tint = Color(0xFFF1EBF6)
    val gain = Color(0xFF1B7340)

    /** 損失、急ぎの注意 */
    val loss = Color(0xFFB3261E)
    val lossTint = Color(0xFFFDF1F0)

    /** 過熱などの軽い注意 */
    val caution = Color(0xFF7A4300)
    val cautionTint = Color(0xFFFBE9D0)
    val ink = Color(0xFF1C1524)
    val sub = Color(0xFF5F566B)
    val line = Color(0xFFE4DCEC)
}

private val zenKaku =
    FontFamily(
        Font(R.font.zen_kaku_regular, FontWeight.Normal),
        Font(R.font.zen_kaku_bold, FontWeight.Bold),
    )

private fun style(size: Int, line: Int, weight: FontWeight = FontWeight.Normal) =
    TextStyle(fontFamily = zenKaku, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight)

/** 大きさは、画面名 24、見出し 18、小見出し 16、本文 15、補足 13 だけにする */
private val typography =
    Typography(
        headlineMedium = style(24, 32, FontWeight.Bold),
        titleLarge = style(18, 26, FontWeight.Bold),
        titleMedium = style(16, 24, FontWeight.Bold),
        titleSmall = style(15, 24, FontWeight.Bold),
        bodyLarge = style(15, 24),
        bodyMedium = style(15, 24),
        bodySmall = style(13, 20),
        labelLarge = style(15, 24, FontWeight.Bold),
        labelMedium = style(12, 16),
        labelSmall = style(12, 16),
    )

private val colors =
    lightColorScheme(
        primary = AppColors.accent,
        onPrimary = Color.White,
        primaryContainer = AppColors.tint,
        onPrimaryContainer = AppColors.accent,
        secondaryContainer = AppColors.tint,
        onSecondaryContainer = AppColors.accent,
        background = Color.White,
        onBackground = AppColors.ink,
        surface = Color.White,
        onSurface = AppColors.ink,
        onSurfaceVariant = AppColors.sub,
        surfaceContainer = Color.White,
        outline = AppColors.sub,
        outlineVariant = AppColors.line,
        error = AppColors.loss,
    )

@Composable
fun AppTheme(content: @Composable () -> Unit) =
    MaterialTheme(colors, typography = typography) { Surface(Modifier.fillMaxSize(), content = content) }
