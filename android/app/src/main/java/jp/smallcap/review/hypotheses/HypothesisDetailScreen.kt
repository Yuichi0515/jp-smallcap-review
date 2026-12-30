package jp.smallcap.review.hypotheses

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import jp.smallcap.review.RestReader
import jp.smallcap.review.candidates.formatYenJa
import jp.smallcap.review.holdings.PlanRow
import jp.smallcap.review.holdings.formatPrice
import jp.smallcap.review.holdings.stockLabel
import jp.smallcap.review.signedPct
import jp.smallcap.review.stocks.KeyNumber
import jp.smallcap.review.ui.AppColors
import jp.smallcap.review.ui.KeyNumberGrid
import jp.smallcap.review.ui.Note
import jp.smallcap.review.ui.PriceRuler
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** 仮説の画面から開く所 */
class HypothesisActions(val onBack: () -> Unit, val onStock: (String) -> Unit, val onWeb: (String) -> Unit)

/** 仮説の詳細（閲覧のみ）。端末の戻る操作は MainActivity の BackHandler で onBack と同じ動きにする */
@Composable
fun HypothesisDetailScreen(api: HypothesisApi, rest: RestReader, id: String, plan: PlanRow?, actions: HypothesisActions) {
    var detail by remember(id) { mutableStateOf<HypothesisDetail?>(null) }
    var review by remember(id) { mutableStateOf<HypothesisReview?>(null) }
    var error by remember(id) { mutableStateOf<String?>(null) }
    LaunchedEffect(id) {
        val r = withContext(Dispatchers.IO) { loadHypothesisDetail(api, id) }
        r.onSuccess {
            detail = it
            review = withContext(Dispatchers.IO) { loadReview(rest, it) }
        }
        r.onFailure { error = HYPOTHESIS_LOAD_ERROR }
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.spacedBy(16.dp)) {
        TextButton(onClick = actions.onBack) { Text("戻る") }
        error?.let { Text(it, color = AppColors.loss) }
        val d = detail
        if (d != null) HypothesisBody(d, review, plan, actions) else if (error == null) Text("読み込み中…")
    }
}

@Composable
fun HypothesisBody(d: HypothesisDetail, review: HypothesisReview?, plan: PlanRow?, actions: HypothesisActions) {
    val type = MaterialTheme.typography
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
        Column(Modifier.weight(1f)) {
            Note("${hypothesisStatusLabel(d.status)}、${d.createdDate} に作成")
            Text(stockLabel(d.name, d.code), style = type.headlineMedium)
        }
        review?.change?.let {
            Column(horizontalAlignment = Alignment.End) {
                Text(signedPct(it), color = if (it < 0) AppColors.loss else AppColors.gain, style = type.headlineMedium)
                Note("作成からの株価")
            }
        }
    }
    Text("なぜ有望か", style = type.titleLarge)
    Text(d.body)

    Text("決算と比べた結果", style = type.titleLarge)
    val checks = review?.checks
    when {
        review == null -> Text("読み込み中…")
        checks == null -> Text("決算と比べた結果を読み込めませんでした", color = AppColors.loss)
        checks.isEmpty() -> Text("まだ決算は出ていません")
        else -> {
            var all by remember(d.id) { mutableStateOf(false) }
            checks.take(if (all) checks.size else 1).forEach { Check(it) }
            if (!all && checks.size > 1) TextButton({ all = true }) { Text("前の決算 ${checks.size - 1} 件を見る") }
        }
    }

    Text("売買の計画${if (plan != null && !plan.holding) "（まだ買っていません）" else ""}", style = type.titleLarge)
    if (plan != null) CurrentPlan(plan)
    // 終わった計画は短く出す。今の計画の行を読めなかったときも、ここに出す
    val others = d.plans.filter { plan == null || (it.status != "holding" && it.status != "planned") }
    if (plan == null && others.isEmpty()) Text("計画はありません")
    others.forEach {
        Note("${planStatusLabel(it.status)}：購入 ${formatPrice(it.entryPrice)}、損切り率 ${formatStopLossPct(it.stopLossPct)}、目標 ${formatPrice(it.targetPrice)}")
    }

    OutlinedButton({ actions.onStock(d.code) }, Modifier.fillMaxWidth()) { Text("銘柄を見る") }
    OutlinedButton({ actions.onWeb("/hypotheses/${d.id}") }, Modifier.fillMaxWidth()) { Text("Web を開いて書き直す") }
}

@Composable
private fun CurrentPlan(plan: PlanRow) {
    PriceRuler(plan, big = true)
    val qty = plan.profit.qty
    val amount = if (qty != null && plan.entry != null) qty * plan.entry else null
    val loss = if (qty != null && plan.entry != null && plan.stop != null) (plan.entry - plan.stop) * qty else null
    fun yen(v: Double?) = formatPrice(v?.let { Math.round(it).toDouble() })
    KeyNumberGrid(
        listOf(
            KeyNumber("株数", formatPrice(qty).replace("円", "株"), ""),
            KeyNumber("使う金額", yen(amount), ""),
            KeyNumber("損切りしたときの損失", yen(loss), ""),
        ),
    )
}

/** 決算 1 回分の検証 */
@Composable
private fun Check(c: HypothesisCheck) {
    val badge = Modifier.clip(RoundedCornerShape(4.dp)).background(if (c.warning) AppColors.cautionTint else AppColors.tint)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            if (c.warning) "要注意" else "順調",
            badge.padding(horizontal = 8.dp, vertical = 2.dp),
            color = if (c.warning) AppColors.caution else AppColors.accent,
            style = MaterialTheme.typography.titleSmall,
        )
        Text("${c.date} の決算${if (c.reasons.isEmpty()) "" else "：" + c.reasons.joinToString("、")}")
    }
    KeyNumberGrid(
        listOf(
            KeyNumber("営業利益の伸び", signedPct(c.opGrowth), "前の年の同じ期間と比べて"),
            KeyNumber("売上の伸び", signedPct(c.salesGrowth), "前の年の同じ期間と比べて"),
            KeyNumber("営業利益の会社予想", formatYenJa(c.forecastNow), "前は ${formatYenJa(c.forecastBefore)}"),
            KeyNumber("株価", formatPrice(c.priceNow), "作成時は ${formatPrice(c.priceStart)}"),
        ),
    )
}
