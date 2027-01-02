package jp.smallcap.review.candidates

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import jp.smallcap.review.ui.AppColors
import jp.smallcap.review.ui.AppIcons
import jp.smallcap.review.ui.Note

/** 「自分で追加した会社」の節から呼ぶ操作 */
class ManualActions(
    val onQuery: (String) -> Unit = {},
    val onSearch: () -> Unit = {},
    val onAdd: (FoundCompany) -> Unit = {},
    val onRemove: (ManualCompany) -> Unit = {},
)

/** 自分で追加した会社。会社を押すと銘柄の画面を開き、そこから分析に進む */
@Composable
fun ManualSection(state: ManualState, actions: ManualActions, onOpen: (String) -> Unit) {
    val rows = state.rows.orEmpty()
    Column(Modifier.padding(top = 20.dp, bottom = 12.dp)) {
        Text("自分で追加した会社" + if (rows.isEmpty()) "" else " ${rows.size} 社", style = MaterialTheme.typography.titleLarge)
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            OutlinedTextField(
                value = state.query,
                onValueChange = actions.onQuery,
                label = { Text("証券コードか会社名") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { if (!state.busy) actions.onSearch() }),
                modifier = Modifier.weight(1f),
            )
            Button(actions.onSearch, enabled = !state.busy && state.query.isNotBlank()) { Text("追加") }
        }
        state.error?.let { Text(it, color = AppColors.loss) }
        state.message?.let { Text(it) }
        if (state.found.isNotEmpty()) FoundBox(state, actions.onAdd)
        rows.forEach { c ->
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f).clickable { onOpen(c.code) }.padding(vertical = 12.dp)) {
                    Text(c.name, style = MaterialTheme.typography.titleMedium)
                    Note("${c.code}、時価総額 ${formatYenJa(c.marketCap)}、体温 ${c.temperature ?: "-"}")
                    Note(c.lastReport ?: "まだ分析していません")
                }
                TextButton({ actions.onRemove(c) }, enabled = !state.busy) { Text("外す") }
            }
            HorizontalDivider(color = AppColors.line)
        }
    }
}

/** 当てはまる会社が複数あるときの選択肢。押すと追加する */
@Composable
private fun FoundBox(state: ManualState, onAdd: (FoundCompany) -> Unit) {
    Column(Modifier.padding(top = 8.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(AppColors.tint).padding(16.dp, 12.dp)) {
        Text("追加する会社を選んでください。" + if (state.found.size >= SEARCH_LIMIT) "先頭の $SEARCH_LIMIT 社を出しています。" else "")
        state.found.forEachIndexed { i, c ->
            if (i > 0) HorizontalDivider(color = AppColors.line)
            Row(
                Modifier.fillMaxWidth().clickable(enabled = !state.busy) { onAdd(c) }.padding(vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(c.name, style = MaterialTheme.typography.titleSmall)
                    Note("${c.code}、${c.market}")
                }
                Icon(AppIcons.next, contentDescription = null, Modifier.size(20.dp))
            }
        }
    }
}
