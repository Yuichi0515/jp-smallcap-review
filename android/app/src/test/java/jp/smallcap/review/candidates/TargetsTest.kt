package jp.smallcap.review.candidates

import java.time.LocalDate
import org.junit.Assert.*
import org.junit.Test

/** Web の targets.test.ts と同じ境目を確かめる */
class TargetsTest {
    private val today = LocalDate.of(2026, 12, 29)

    private fun pick(code: String, rank: Int, score: Double, s: Strategy = Strategy.KIYOHARA) =
        TargetPick(s, code, "会社$code", rank.toDouble(), score)

    private fun excluded(f: TargetFacts) = isExcluded("4000", today, f)

    private fun on(d: String) = mapOf("4000" to LocalDate.parse(d))

    @Test
    fun `3 位で 65 点は入り、4 位で 90 点と、1 位で 64_9 点は入らない`() {
        val r = pickCompanies(listOf(pick("1001", 3, 65.0), pick("1002", 4, 90.0), pick("1003", 1, 64.9)))
        assertEquals(listOf("1001"), r.map { it.code })
    }

    @Test
    fun `会社ごとに 1 件にまとめ、良い順位、高いスコア、コードの順に並べる`() {
        val r =
            pickCompanies(
                listOf(
                    pick("2000", 3, 80.0), pick("2000", 1, 70.0, Strategy.ENDO), pick("2000", 2, 99.0, Strategy.MERGED),
                    pick("2002", 1, 70.0), pick("2001", 1, 70.0, Strategy.ENDO), pick("2003", 1, 90.0, Strategy.MERGED),
                ),
            )
        assertEquals(listOf("2003", "2000", "2001", "2002"), r.map { it.code })
        assertEquals(listOf(Strategy.ENDO, Strategy.MERGED, Strategy.KIYOHARA), r[1].picks.map { it.strategy })
        assertEquals("合流 1 位 90 点", r[0].reason)
    }

    @Test
    fun `保有中、最近の分析、警告、公開買付があれば外す`() {
        assertFalse(excluded(TargetFacts()))
        assertTrue(excluded(TargetFacts(holding = setOf("4000"))))
        assertTrue(excluded(TargetFacts(lastReport = on("2026-11-29"))))
        assertFalse(excluded(TargetFacts(lastReport = on("2026-11-28"))))
        assertFalse(excluded(TargetFacts(lastReport = on("2026-12-20"), lastDisclosed = on("2026-12-21"))))
        assertTrue(excluded(TargetFacts(lastReport = on("2026-12-20"), lastDisclosed = on("2026-12-20"))))
        assertTrue(excluded(TargetFacts(flags = mapOf("4000" to setOf("burning_cash")))))
        assertFalse(excluded(TargetFacts(flags = mapOf("4000" to setOf("other")))))
        assertTrue(excluded(TargetFacts(tobDates = mapOf("4000" to listOf(LocalDate.parse("2026-07-02"))))))
        assertFalse(excluded(TargetFacts(tobDates = mapOf("4000" to listOf(LocalDate.parse("2026-07-01"))))))
    }

    @Test
    fun `読み込んで、最新の行で判定する`() {
        val rest = { path: String ->
            when {
                path.startsWith("candidates?select=run_date") -> """[{"run_date":"2026-12-29"}]"""
                path.startsWith("candidates") && "eq.merged" in path ->
                    """[{"code":"1","rank":1,"score":"88.2","stocks":{"name":"Ａ社"}},{"code":"2","rank":2,"score":80,"stocks":null}]"""
                path.startsWith("analysis_reports") -> """[{"code":"2","created_at":"2026-12-27T16:00:00Z"}]"""
                path.startsWith("financial_statements") ->
                    """[{"code":"2","disclosed_date":"2026-12-28"},{"code":"2","disclosed_date":"2026-08-10"}]"""
                path.startsWith("metrics_daily") -> """[{"code":"1","flags":[]},{"code":"1","flags":["burning_cash"]}]"""
                path.startsWith("edinet_documents") ->
                    """[{"code":"1","submitted_at":"2026-12-01T00:00:00Z","withdrawal_status":"1"}]"""
                else -> "[]"
            }
        }
        // 1 の警告は古い行だけ、公開買付は取下げ。2 の分析は日本時間で 12/28 なので、同じ日の決算では外したまま
        assertEquals(listOf("A社"), loadTargets(rest, today).map { it.name })
    }
}
