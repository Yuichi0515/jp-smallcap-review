package jp.smallcap.review.candidates

import java.time.LocalDate
import org.junit.Assert.*
import org.junit.Test

/** Web の targets.test.ts と同じ境目を確かめる */
class TargetsTest {
    private val today = LocalDate.of(2026, 12, 29)

    private fun pick(code: String, rank: Int, score: Double, s: Strategy = Strategy.KIYOHARA, day: String = "2026-12-29") =
        TargetPick(s, code, "会社$code", rank.toDouble(), score, day)

    private fun excluded(f: TargetFacts) = isExcluded("4000", today, f)

    private fun on(d: String) = mapOf("4000" to LocalDate.parse(d))

    private val good = TargetMetrics(volumeRatio = 1.2, maGap25d = 0.01, temperature = "良好", opGrowth = 0.1, growthRate = 0.1, per = 12.0)

    @Test
    fun `基準日の最高スコアが 65 点以上なら順位に関わらず入り、64_9 点は入らない`() {
        val r = pickCompanies(listOf(pick("1001", 9, 65.0), pick("1002", 4, 90.0), pick("1003", 1, 64.9)))
        assertEquals(listOf("1002", "1001"), r.map { it.code })
    }

    @Test
    fun `基準日は全戦略でいちばん新しい run_date で、古い日の候補は入らない`() {
        val r = pickCompanies(listOf(pick("1001", 1, 90.0, day = "2026-12-28"), pick("1002", 1, 80.0, Strategy.ENDO)))
        assertEquals(listOf("1002"), r.map { it.code })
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
        assertTrue(r[0].reason.startsWith("合流 1 位 90 点"))
    }

    private fun streakOf(vararg days: String): Int {
        // 1002 が基準日（12-29）に出る。他の会社で、各日が営業日として存在することにする
        val all = listOf("2026-12-29", "2026-12-28", "2026-12-27", "2026-12-26", "2026-12-25").map { pick("9999", 1, 70.0, day = it) }
        val mine = days.map { pick("1001", 1, 70.0, day = it) }
        return pickCompanies(all + mine).first { it.code == "1001" }.streak
    }

    @Test
    fun `連続は 3 日で数え、間が 1 日抜けたら数え直す`() {
        assertEquals(3, streakOf("2026-12-29", "2026-12-28", "2026-12-27"))
        assertEquals(2, streakOf("2026-12-29", "2026-12-28"))
        assertEquals(2, streakOf("2026-12-29", "2026-12-28", "2026-12-26", "2026-12-25"))
    }

    @Test
    fun `連続日数は全戦略の run_date の和集合で数え、10 日までで止める`() {
        val days = (1..12).map { LocalDate.of(2026, 12, 29).minusDays(it - 1L).toString() }
        val r = pickCompanies(days.map { pick("1001", 1, 70.0, day = it) })
        assertEquals(10, r[0].streak)
        val other = pickCompanies(listOf(pick("1001", 1, 70.0, Strategy.ENDO), pick("1001", 2, 70.0, Strategy.MERGED, "2026-12-28")))
        assertEquals(2, other[0].streak)
    }

    @Test
    fun `理由の文に営業日連続を足し、10 日以上は 10 営業日以上連続にする`() {
        val p = pick("1001", 1, 88.2, Strategy.MERGED)
        assertEquals("合流 1 位 88.2 点・3 営業日連続", TargetCompany("1001", "A", listOf(p), 3).reason)
        assertEquals("合流 1 位 88.2 点・9 営業日連続", TargetCompany("1001", "A", listOf(p), 9).reason)
        assertEquals("合流 1 位 88.2 点・10 営業日以上連続", TargetCompany("1001", "A", listOf(p), 10).reason)
    }

    @Test
    fun `熱量は出来高比 1_2 以上、乖離が 0 より大きい、過熱でない`() {
        assertTrue(meetsCriteria(3, good))
        assertFalse(meetsCriteria(3, good.copy(volumeRatio = 1.19)))
        assertFalse(meetsCriteria(3, good.copy(maGap25d = 0.0)))
        assertFalse(meetsCriteria(3, good.copy(temperature = "過熱")))
        assertFalse(meetsCriteria(3, good.copy(temperature = null)))
        assertFalse(meetsCriteria(3, good.copy(volumeRatio = null)))
    }

    @Test
    fun `利益の裏付けは営業利益と売上の伸びが 0_1 以上で、PER があること`() {
        assertFalse(meetsCriteria(3, good.copy(opGrowth = 0.09)))
        assertFalse(meetsCriteria(3, good.copy(growthRate = 0.09)))
        assertFalse(meetsCriteria(3, good.copy(opGrowth = null)))
        assertFalse(meetsCriteria(3, good.copy(per = null)))
        assertFalse(meetsCriteria(3, null))
    }

    @Test
    fun `連続が 2 日なら、熱量と利益を満たしても出さない`() {
        assertFalse(meetsCriteria(2, good))
    }

    @Test
    fun `3 つすべてを満たした会社だけを選ぶ`() {
        val days = listOf("2026-12-29", "2026-12-28", "2026-12-27")
        val picks = days.flatMap { d -> listOf("1001", "1002", "1003").map { pick(it, 1, 70.0, day = d) } } +
            pick("1004", 1, 70.0, day = "2026-12-29")
        val facts =
            TargetFacts(
                metrics =
                    mapOf(
                        "1001" to good, "1002" to good.copy(volumeRatio = 1.19), "1003" to good.copy(per = null),
                        "1004" to good,
                    ),
            )
        assertEquals(listOf("1001"), selectTargets(picks, today, facts).map { it.code })
    }

    @Test
    fun `保有中、最近の分析、警告、公開買付、株式分割の疑いがあれば外す`() {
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
        assertTrue(excluded(TargetFacts(metrics = mapOf("4000" to good.copy(maGap25d = -0.4)))))
        assertFalse(excluded(TargetFacts(metrics = mapOf("4000" to good.copy(maGap25d = -0.39)))))
    }

    @Test
    fun `読み込んで、最新の行で判定する`() {
        val rest = { path: String ->
            val metric =
                """"volume_ratio":1.5,"ma_gap_25d":0.05,"temperature":"良好","op_growth":0.2,"growth_rate":"0.3","per":10"""
            when {
                path.startsWith("candidates?select=run_date&") && "eq.merged" in path ->
                    """[{"run_date":"2026-12-29"},{"run_date":"2026-12-29"},{"run_date":"2026-12-28"},{"run_date":"2026-12-27"}]"""
                path.startsWith("candidates") && "eq.merged" in path ->
                    """[{"run_date":"2026-12-29","code":"1","rank":9,"score":"88.2","stocks":{"name":"Ａ社"}},
                        |{"run_date":"2026-12-28","code":"1","rank":2,"score":80,"stocks":null},
                        |{"run_date":"2026-12-27","code":"1","rank":2,"score":80,"stocks":null},
                        |{"run_date":"2026-12-29","code":"2","rank":2,"score":80,"stocks":null},
                        |{"run_date":"2026-12-28","code":"2","rank":2,"score":80,"stocks":null},
                        |{"run_date":"2026-12-27","code":"2","rank":2,"score":80,"stocks":null}]""".trimMargin()
                path.startsWith("analysis_reports") -> """[{"code":"2","created_at":"2026-12-27T16:00:00Z"}]"""
                path.startsWith("financial_statements") ->
                    """[{"code":"2","disclosed_date":"2026-12-28"},{"code":"2","disclosed_date":"2026-08-10"}]"""
                path.startsWith("metrics_daily") ->
                    """[{"code":"1","flags":[],$metric},{"code":"1","flags":["burning_cash"],"volume_ratio":0.1},
                        |{"code":"2","flags":[],$metric}]""".trimMargin()
                path.startsWith("edinet_documents") ->
                    """[{"code":"1","submitted_at":"2026-12-01T00:00:00Z","withdrawal_status":"1"}]"""
                else -> "[]"
            }
        }
        // 1 の警告と悪い指標は古い行だけ、公開買付は取下げ。2 の分析は日本時間で 12/28 なので、同じ日の決算では外したまま
        val r = loadTargets(rest, today)
        assertEquals(listOf("A社"), r.map { it.name })
        assertEquals("合流 9 位 88.2 点・3 営業日連続", r[0].reason)
    }
}
