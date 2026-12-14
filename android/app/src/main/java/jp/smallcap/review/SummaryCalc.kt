package jp.smallcap.review

/** 損切り接近の目安（終値が損切りラインの何割以内か）。Web の PLAN_DEFAULTS と同じ */
const val NEAR_STOP_PCT = 0.03

/** 損切り率が無いときの既定（%）。Web と同じ */
const val DEFAULT_STOP_LOSS_PCT = 20.0

/** 資金（円）と同時保有の上限。Web と同じ */
const val CAPITAL_JPY = 200_000
const val MAX_POSITIONS = 5

/** 浮動小数点の誤差で境界の判定がぶれないための余裕 */
private const val EPSILON = 1e-9

/** 保有 1 件の入力（plans の holding の行と、最新の終値） */
data class HoldingInput(
    val code: String,
    val budget: Double,
    val entry: Double?,
    val close: Double?,
    val stopLossPct: Double? = null,
    val target: Double? = null,
)

/** 保有 1 件の評価。株価かエントリー価格が無いときは取得額で評価し、損益は 0 */
data class HoldingValue(
    val code: String,
    val shares: Double?,
    val value: Double,
    val pnl: Double,
    val pnlPct: Double?,
    val priceMissing: Boolean,
)

data class SummaryResult(
    val holdings: List<HoldingValue>,
    val totalCost: Double,
    val totalValue: Double,
    val totalPnl: Double,
    /** 保有が無い、または取得額の合計が 0 なら null */
    val totalPnlPct: Double?,
)

/** 保有評価額と損益を計算する。定義は android/tests/expected/README.md */
fun calcSummary(inputs: List<HoldingInput>): SummaryResult {
    val rows =
        inputs.map { h ->
            val entry = h.entry
            val close = h.close
            if (entry == null || entry <= 0 || close == null) {
                HoldingValue(h.code, null, h.budget, 0.0, if (h.budget > 0) 0.0 else null, true)
            } else {
                val shares = h.budget / entry
                val value = shares * close
                val pnl = value - h.budget
                HoldingValue(h.code, shares, value, pnl, if (h.budget > 0) pnl / h.budget else null, false)
            }
        }
    val cost = inputs.sumOf { it.budget }
    val value = rows.sumOf { it.value }
    val pnl = value - cost
    return SummaryResult(rows, cost, value, pnl, if (cost > 0) pnl / cost else null)
}

/** 損切り・目標までの距離。Web の calcDistance と同じ定義 */
data class Distance(
    val stopDistance: Double,
    val targetDistance: Double?,
    val nearStop: Boolean,
    val stopBroken: Boolean,
    val targetReached: Boolean,
)

fun calcDistance(close: Double, stop: Double, target: Double?, nearStopPct: Double = NEAR_STOP_PCT): Distance {
    val stopDistance = (close - stop) / close
    return Distance(
        stopDistance = stopDistance,
        targetDistance = target?.let { (it - close) / close },
        nearStop = stopDistance <= nearStopPct + EPSILON,
        stopBroken = close < stop,
        targetReached = target != null && close >= target,
    )
}

/** 要対応の種類。宣言の順が画面の並び順 */
enum class AlertKind(val label: String) {
    STOP_BROKEN("損切り割れ"),
    NEAR_STOP("損切り接近"),
    TARGET_REACHED("目標到達"),
}

data class AlertItem(val code: String, val kind: AlertKind, val close: Double, val stop: Double)

/** 損切りライン = 想定エントリー価格 × (1 − 損切り率 / 100)。出せなければ null */
fun stopPrice(entry: Double?, stopLossPct: Double?): Double? =
    if (entry == null || entry <= 0) null else entry * (1 - (stopLossPct ?: DEFAULT_STOP_LOSS_PCT) / 100)

/** 損切り割れ、損切り接近、目標到達の保有だけを、この順に並べる。1 件は 1 つの種類だけ */
fun buildAlerts(inputs: List<HoldingInput>): List<AlertItem> =
    inputs
        .mapNotNull { h ->
            val close = h.close
            val stop = stopPrice(h.entry, h.stopLossPct)
            if (close == null || close <= 0 || stop == null) return@mapNotNull null
            val d = calcDistance(close, stop, h.target)
            val kind =
                when {
                    d.stopBroken -> AlertKind.STOP_BROKEN
                    d.nearStop -> AlertKind.NEAR_STOP
                    d.targetReached -> AlertKind.TARGET_REACHED
                    else -> null
                }
            kind?.let { AlertItem(h.code, it, close, stop) }
        }
        .sortedBy { it.kind.ordinal }
