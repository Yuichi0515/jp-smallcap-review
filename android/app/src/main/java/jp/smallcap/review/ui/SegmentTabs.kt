package jp.smallcap.review.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

/** 一覧の切り替え。選んでいるものだけ白くする */
@Composable
fun <T> SegmentTabs(items: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    val shape = RoundedCornerShape(10.dp)
    Row(Modifier.padding(vertical = 14.dp).fillMaxWidth().clip(shape).background(AppColors.tint).padding(4.dp)) {
        items.forEach { (value, label) ->
            val on = value == selected
            Text(
                label,
                Modifier.weight(1f).clip(shape).background(if (on) Color.White else Color.Transparent)
                    .selectable(on, role = Role.Tab) { onSelect(value) }.padding(vertical = 12.dp),
                color = if (on) AppColors.accent else AppColors.sub,
                fontWeight = if (on) FontWeight.Bold else FontWeight.Normal,
                textAlign = TextAlign.Center,
            )
        }
    }
}
