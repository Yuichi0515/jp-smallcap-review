package jp.smallcap.review.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import jp.smallcap.review.stocks.KeyNumber

/** 見出し、値、補足の組を 2 列に並べる */
@Composable
fun KeyNumberGrid(numbers: List<KeyNumber>) {
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        numbers.chunked(2).forEach { pair ->
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
                pair.forEach {
                    Column(Modifier.weight(1f)) {
                        Note(it.label)
                        Text(it.value, style = MaterialTheme.typography.titleLarge)
                        if (it.note.isNotEmpty()) Note(it.note)
                    }
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}
