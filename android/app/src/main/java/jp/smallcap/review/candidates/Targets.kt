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
private const val MAX_RANK = 3
private const val MIN_SCORE = 65.0
private const val REPORT_WINDOW_DAYS = 30L
private const val TOB_WINDOW_DAYS = 180L
private val WARNING_FLAGS = setOf("burning_cash", "op_loss_streak")

/** 公開買付に関する書類の種別コード。Web の TOB_DOC_TYPES と同じ */
private val TOB_DOC_TYPES = listOf("240", "250", "260", "270", "290")

data class TargetPick(val strategy: Strategy, val code: String, val name: String?, val rank: Double, val score: Double)

/** 今日分析する会社。picks は良い順位の順 */
data class TargetCompany(val code: String, val name: String, val picks: List<TargetPick>) {
    /** 例:「合流 1 位 88.2 点」 */
    val reason: String get() = picks[0].let { "${it.strategy.label} ${formatRank(it.rank)} 位 ${formatScore(it.score)} 点" }
}

/** 外すかどうかの判定に使うデータ。日付は日本時間 */
data class TargetFacts(
    val holding: Set<String> = emptySet(),
    val lastReport: Map<String, LocalDate> = emptyMap(),
    val lastDisclosed: Map<String, LocalDate> = emptyMap(),
    val flags: Map<String, Set<String>> = emptyMap(),
    val tobDates: Map<String, List<LocalDate>> = emptyMap(),
)

/** 上位の候補を会社ごとにまとめる。並びは良い順位、高いスコア、コードの順 */
fun pickCompanies(picks: List<TargetPick>): List<TargetCompany> {
    val best = compareBy<TargetPick> { it.rank }.thenByDescending { it.score }
    return picks
        .filter { it.rank <= MAX_RANK && it.score >= MIN_SCORE }
        .groupBy { it.code }
        .map { (code, all) ->
            TargetCompany(code, stockLabel(all.firstNotNullOfOrNull { it.name }, code), all.sortedWith(best.thenBy { it.strategy }))
        }
        .sortedWith(Comparator<TargetCompany> { a, b -> best.compare(a.picks[0], b.picks[0]) }.thenBy { it.code })
}

/** 保有中、最近分析した、警告がある、公開買付の書類がある会社を外す（Web の excludeReasons と同じ） */
fun isExcluded(code: String, today: LocalDate, f: TargetFacts): Boolean {
    fun within(d: LocalDate, days: Long) = ChronoUnit.DAYS.between(d, today) <= days
    val report = f.lastReport[code]
    // 最後のレポートの日より後に決算が出ていれば、もう一度分析する
    val analyzed = report != null && within(report, REPORT_WINDOW_DAYS) && f.lastDisclosed[code]?.isAfter(report) != true
    return code in f.holding || analyzed ||
        f.flags[code].orEmpty().any { it in WARNING_FLAGS } ||
        f.tobDates[code].orEmpty().any { within(it, TOB_WINDOW_DAYS) }
}

private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content

private fun date(v: String?): LocalDate? = v?.let { runCatching { LocalDate.parse(createdDateJst(it)) }.getOrNull() }

/** 今日分析する会社を読み込んで選ぶ。どの問い合わせも新しい順なので、会社ごとに最初の行が最新 */
fun loadTargets(rest: RestReader, today: LocalDate): List<TargetCompany> {
    fun rows(path: String): List<JsonObject> = (Json.parseToJsonElement(rest.get(path)) as JsonArray).map { it.jsonObject }
    val picks =
        Strategy.entries.flatMap { s ->
            val latest = rows("candidates?select=run_date&strategy=eq.${s.key}&order=run_date.desc&limit=1")
            val runDate = latest.firstOrNull()?.str("run_date") ?: return@flatMap emptyList()
            rows(
                "candidates?select=" + enc("code,score,rank,stocks(name)") +
                    "&strategy=eq.${s.key}&run_date=eq.${enc(runDate)}&rank=lte.$MAX_RANK&order=rank.asc",
            ).mapNotNull { r ->
                val rank = r.str("rank")?.toDoubleOrNull() ?: return@mapNotNull null
                val score = r.str("score")?.toDoubleOrNull() ?: return@mapNotNull null
                TargetPick(s, r.str("code") ?: return@mapNotNull null, (r["stocks"] as? JsonObject)?.str("name"), rank, score)
            }
        }
    val companies = pickCompanies(picks)
    if (companies.isEmpty()) return emptyList()

    val code = "&code=" + inList(companies.map { it.code })
    fun latestDate(table: String, column: String): Map<String, LocalDate> =
        rows("$table?select=code,$column$code&order=$column.desc").reversed()
            .mapNotNull { r -> date(r.str(column))?.let { (r.str("code") ?: "") to it } }.toMap()
    val tobSince = today.minusDays(TOB_WINDOW_DAYS)
    val tobs =
        rows(
            "edinet_documents?select=code,submitted_at,withdrawal_status$code&doc_type_code=${inList(TOB_DOC_TYPES)}" +
                "&submitted_at=gte.${tobSince}T00:00:00Z&order=submitted_at.desc",
        ).filter { it.str("withdrawal_status") != "1" }
    val facts =
        TargetFacts(
            holding = rows("plans?select=code&status=eq.holding$code").mapNotNull { it.str("code") }.toSet(),
            lastReport = latestDate("analysis_reports", "created_at"),
            lastDisclosed = latestDate("financial_statements", "disclosed_date"),
            flags =
                rows("metrics_daily?select=code,metric_date,flags$code&order=metric_date.desc").reversed().associate { r ->
                    val flags = (r["flags"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.content }
                    (r.str("code") ?: "") to flags.toSet()
                },
            tobDates = tobs.groupBy({ it.str("code") ?: "" }, { date(it.str("submitted_at")) }).mapValues { it.value.filterNotNull() },
        )
    return companies.filterNot { isExcluded(it.code, today, facts) }
}
