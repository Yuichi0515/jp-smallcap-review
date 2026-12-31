package jp.smallcap.review.candidates

import java.time.LocalDate
import java.time.temporal.ChronoUnit
import jp.smallcap.review.RestReader
import jp.smallcap.review.enc
import jp.smallcap.review.holdings.stockLabel
import jp.smallcap.review.hypotheses.createdDateJst
import jp.smallcap.review.inList
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

/** 「今日分析する会社」を選ぶ基準。Web の TARGET_CRITERIA と同じ値にする */
private const val MIN_SCORE = 65.0
private const val MIN_STREAK_DAYS = 3
private const val MAX_STREAK_DAYS = 10
private const val MIN_VOLUME_RATIO = 1.2
private const val MIN_MA_GAP = 0.0
private const val OVERHEATED = "過熱"
private const val MIN_OP_GROWTH = 0.1
private const val MIN_GROWTH_RATE = 0.1
private const val SPLIT_MA_GAP = -0.4
private const val REPORT_WINDOW_DAYS = 30L
private const val TOB_WINDOW_DAYS = 180L
private const val PAGE = 1000
private val WARNING_FLAGS = setOf("burning_cash", "op_loss_streak")

/** 公開買付に関する書類の種別コード。Web の TOB_DOC_TYPES と同じ */
private val TOB_DOC_TYPES = listOf("240", "250", "260", "270", "290")

/** 戦略ごとの候補 1 行。runDate は候補を出した日（YYYY-MM-DD） */
data class TargetPick(
    val strategy: Strategy,
    val code: String,
    val name: String?,
    val rank: Double,
    val score: Double,
    val runDate: String = "",
)

/** 今日分析する会社。picks は基準日の候補で良い順位の順。streak は基準日までの連続営業日数 */
data class TargetCompany(val code: String, val name: String, val picks: List<TargetPick>, val streak: Int = 0) {
    /** 例:「合流 1 位 88.2 点・3 営業日連続」。10 日以上は「10 営業日以上連続」 */
    val reason: String
        get() {
            val run = if (streak >= MAX_STREAK_DAYS) "$MAX_STREAK_DAYS 営業日以上連続" else "$streak 営業日連続"
            return picks[0].let { "${it.strategy.label} ${formatRank(it.rank)} 位 ${formatScore(it.score)} 点・$run" }
        }
}

/** 最新の指標。値が無いときは null */
data class TargetMetrics(
    val volumeRatio: Double? = null,
    val maGap25d: Double? = null,
    val temperature: String? = null,
    val opGrowth: Double? = null,
    val growthRate: Double? = null,
    val per: Double? = null,
)

/** 外すかどうかの判定に使うデータ。日付は日本時間 */
data class TargetFacts(
    val holding: Set<String> = emptySet(),
    val lastReport: Map<String, LocalDate> = emptyMap(),
    val lastDisclosed: Map<String, LocalDate> = emptyMap(),
    val flags: Map<String, Set<String>> = emptyMap(),
    val tobDates: Map<String, List<LocalDate>> = emptyMap(),
    val metrics: Map<String, TargetMetrics> = emptyMap(),
)

/** 会社ごとに、基準日までに、どれかの戦略の候補へ続けて出ている営業日数を数える。営業日は全戦略の run_date の和集合 */
private fun countStreaks(picks: List<TargetPick>): Map<String, Int> {
    val days = picks.map { it.runDate }.distinct().sortedDescending().take(MAX_STREAK_DAYS)
    return picks.groupBy({ it.code }, { it.runDate }).mapValues { (_, dates) ->
        val set = dates.toSet()
        days.takeWhile { it in set }.size
    }
}

/** 基準日の候補のうちスコアが基準以上のものを会社ごとにまとめる。並びは良い順位、高いスコア、コードの順 */
fun pickCompanies(picks: List<TargetPick>): List<TargetCompany> {
    val base = picks.maxOfOrNull { it.runDate } ?: return emptyList()
    val streaks = countStreaks(picks)
    val best = compareBy<TargetPick> { it.rank }.thenByDescending { it.score }
    return picks
        .filter { it.runDate == base && it.score >= MIN_SCORE }
        .groupBy { it.code }
        .map { (code, all) ->
            TargetCompany(
                code,
                stockLabel(all.firstNotNullOfOrNull { it.name }, code),
                all.sortedWith(best.thenBy { it.strategy }),
                streaks[code] ?: 0,
            )
        }
        .sortedWith(Comparator<TargetCompany> { a, b -> best.compare(a.picks[0], b.picks[0]) }.thenBy { it.code })
}

/** 連続、熱量、利益の裏付けの 3 つをすべて満たすか。指標が null や行なしなら満たさない */
fun meetsCriteria(streak: Int, m: TargetMetrics?): Boolean {
    if (streak < MIN_STREAK_DAYS || m == null) return false
    val heat =
        m.volumeRatio != null && m.volumeRatio >= MIN_VOLUME_RATIO &&
            m.maGap25d != null && m.maGap25d > MIN_MA_GAP &&
            m.temperature != null && m.temperature != OVERHEATED
    val profit =
        m.opGrowth != null && m.opGrowth >= MIN_OP_GROWTH &&
            m.growthRate != null && m.growthRate >= MIN_GROWTH_RATE &&
            m.per != null
    return heat && profit
}

/** 保有中、最近分析した、警告がある、公開買付の書類がある、株式分割の疑いがある会社を外す（Web の excludeReasons と同じ） */
fun isExcluded(code: String, today: LocalDate, f: TargetFacts): Boolean {
    fun within(d: LocalDate, days: Long) = ChronoUnit.DAYS.between(d, today) <= days
    val report = f.lastReport[code]
    // 最後のレポートの日より後に決算が出ていれば、もう一度分析する
    val analyzed = report != null && within(report, REPORT_WINDOW_DAYS) && f.lastDisclosed[code]?.isAfter(report) != true
    val gap = f.metrics[code]?.maGap25d
    return code in f.holding || analyzed ||
        f.flags[code].orEmpty().any { it in WARNING_FLAGS } ||
        f.tobDates[code].orEmpty().any { within(it, TOB_WINDOW_DAYS) } ||
        (gap != null && gap <= SPLIT_MA_GAP)
}

/** 候補から今日分析する会社を選ぶ。DB には触らない */
fun selectTargets(picks: List<TargetPick>, today: LocalDate, f: TargetFacts): List<TargetCompany> =
    pickCompanies(picks).filter { !isExcluded(it.code, today, f) && meetsCriteria(it.streak, f.metrics[it.code]) }

private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content

private fun JsonObject.dbl(key: String): Double? = str(key)?.toDoubleOrNull()

private fun date(v: String?): LocalDate? = v?.let { runCatching { LocalDate.parse(createdDateJst(it)) }.getOrNull() }

/** 今日分析する会社を読み込んで選ぶ。どの問い合わせも新しい順なので、会社ごとに最初の行が最新 */
fun loadTargets(rest: RestReader, today: LocalDate): List<TargetCompany> {
    fun rows(path: String): List<JsonObject> = (Json.parseToJsonElement(rest.get(path)) as JsonArray).map { it.jsonObject }

    /** 1,000 行の上限で欠けないよう、ページごとに読み切る */
    fun allRows(path: String): List<JsonObject> {
        val out = mutableListOf<JsonObject>()
        var offset = 0
        while (true) {
            val page = rows("$path&limit=$PAGE&offset=$offset")
            out += page
            if (page.size < PAGE) return out
            offset += PAGE
        }
    }
    val picks =
        Strategy.entries.flatMap { s ->
            val dates =
                allRows("candidates?select=run_date&strategy=eq.${s.key}&order=run_date.desc")
                    .mapNotNull { it.str("run_date") }.distinct().take(MAX_STREAK_DAYS)
            if (dates.isEmpty()) return@flatMap emptyList()
            allRows(
                "candidates?select=" + enc("run_date,code,score,rank,stocks(name)") +
                    "&strategy=eq.${s.key}&run_date=${inList(dates)}&order=run_date.desc,rank.asc,code.asc",
            ).mapNotNull { r ->
                val rank = r.dbl("rank") ?: return@mapNotNull null
                val score = r.dbl("score") ?: return@mapNotNull null
                TargetPick(
                    s, r.str("code") ?: return@mapNotNull null, (r["stocks"] as? JsonObject)?.str("name"),
                    rank, score, r.str("run_date") ?: return@mapNotNull null,
                )
            }
        }
    // 全戦略の和集合で、新しい順に MAX_STREAK_DAYS 回分だけ使う
    val keep = picks.map { it.runDate }.distinct().sortedDescending().take(MAX_STREAK_DAYS).toSet()
    val recent = picks.filter { it.runDate in keep }
    val companies = pickCompanies(recent)
    if (companies.isEmpty()) return emptyList()

    val code = "&code=" + inList(companies.map { it.code })
    fun latestDate(table: String, column: String): Map<String, LocalDate> =
        allRows("$table?select=code,$column$code&order=$column.desc").reversed()
            .mapNotNull { r -> date(r.str(column))?.let { (r.str("code") ?: "") to it } }.toMap()
    val tobSince = today.minusDays(TOB_WINDOW_DAYS)
    val tobs =
        allRows(
            "edinet_documents?select=code,submitted_at,withdrawal_status$code&doc_type_code=${inList(TOB_DOC_TYPES)}" +
                "&submitted_at=gte.${tobSince}T00:00:00Z&order=submitted_at.desc",
        ).filter { it.str("withdrawal_status") != "1" }
    val metricRows =
        allRows(
            "metrics_daily?select=" +
                enc("code,metric_date,flags,volume_ratio,ma_gap_25d,temperature,op_growth,growth_rate,per") +
                "$code&order=metric_date.desc",
        ).reversed()
    val facts =
        TargetFacts(
            holding = allRows("plans?select=code&status=eq.holding$code").mapNotNull { it.str("code") }.toSet(),
            lastReport = latestDate("analysis_reports", "created_at"),
            lastDisclosed = latestDate("financial_statements", "disclosed_date"),
            flags =
                metricRows.associate { r ->
                    val flags = (r["flags"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.content }
                    (r.str("code") ?: "") to flags.toSet()
                },
            tobDates = tobs.groupBy({ it.str("code") ?: "" }, { date(it.str("submitted_at")) }).mapValues { it.value.filterNotNull() },
            metrics =
                metricRows.associate { r ->
                    (r.str("code") ?: "") to
                        TargetMetrics(
                            r.dbl("volume_ratio"), r.dbl("ma_gap_25d"), r.str("temperature"),
                            r.dbl("op_growth"), r.dbl("growth_rate"), r.dbl("per"),
                        )
                },
        )
    return selectTargets(recent, today, facts)
}
