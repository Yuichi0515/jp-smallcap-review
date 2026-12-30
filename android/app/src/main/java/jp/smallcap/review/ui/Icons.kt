package jp.smallcap.review.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

/** 線だけのアイコン。path は 24×24 の SVG と同じ書き方。色は使う側の Icon が付ける */
private fun lineIcon(name: String, path: String): ImageVector =
    ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f)
        .addPath(
            pathData = addPathNodes(path),
            stroke = SolidColor(Color.Black),
            strokeLineWidth = 1.8f,
            strokeLineCap = StrokeCap.Round,
            strokeLineJoin = StrokeJoin.Round,
        )
        .build()

object AppIcons {
    val home = lineIcon("home", "M4 11l8-7 8 7v9H4z")
    val holdings = lineIcon("holdings", "M4 8h16v12H4zM9 8V5h6v3")
    val candidates = lineIcon("candidates", "M5 11a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M16 16l4 4")
    val notifications = lineIcon("notifications", "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4")
    val next = lineIcon("next", "M9 6l6 6-6 6")
}
