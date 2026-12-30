package jp.smallcap.review.candidates

import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class CandidatesTest {
    @Test
    fun `金額・スコアは Web の format_test と同じ文字になる`() {
        val yen = listOf(1_234_500_000.0, 300_000_000.0, 95_000_000.0, 12_500.0, 500.0, -250_000_000.0)
        assertEquals(listOf("12.3億円", "3億円", "9500万円", "1.3万円", "500円", "-2.5億円"), yen.map { formatYenJa(it) })
        assertEquals("-", formatYenJa(null))
        assertEquals("-", formatYenJa(Double.NaN))
        assertEquals(listOf("12.3", "5", "-"), listOf(formatScore(12.34), formatScore(5.0), formatScore(null)))
    }

    @Test
    fun `選定理由は指標名と点数を並べ、形の違う要素は読み飛ばす`() {
        val json = Json.parseToJsonElement("[{\"metric\":\"pbr\",\"value\":0.8,\"points\":2},{\"metric\":\"per\"},1,null]")
        assertEquals("pbr（2点）、per", formatReasons(json))
        assertEquals("", formatReasons(null))
        assertEquals("", formatReasons(Json.parseToJsonElement("null")))
    }

    private val candidatesJson =
        "[{\"code\":\"3333\",\"score\":\"5\",\"rank\":null,\"reasons\":[],\"stocks\":{\"name\":\"順位なし\"}}," +
            "{\"code\":\"2222\",\"score\":\"30.25\",\"rank\":2,\"reasons\":[{\"metric\":\"pbr\",\"points\":1.5}]," +
            "\"stocks\":[{\"name\":\"二番\"}]}," +
            "{\"code\":\"1111\",\"score\":40,\"rank\":1,\"reasons\":[{\"metric\":\"per\",\"points\":2}]," +
            "\"stocks\":{\"name\":\"一番\"}}]"
    private val metricsJson =
        "[{\"code\":\"1111\",\"market_cap\":\"1234500000\",\"avg_turnover_20d\":95000000," +
            "\"kiyohara_level\":\"A\",\"temperature\":\"hot\"}]"

    @Test
    fun `順位の昇順に並べ、順位なしは最後。指標は同じコードの行を合わせる`() {
        val rows = buildCandidateRows(candidatesJson, metricsJson)
        assertEquals(listOf("1111", "2222", "3333"), rows.map { it.code })
        assertEquals(listOf("一番", "二番", "順位なし"), rows.map { it.name })
        assertEquals("A", rows[0].kiyoharaLevel)
        assertNull(rows[1].marketCap)
        assertEquals("30.3", formatScore(rows[1].score))
        assertEquals("pbr（1.5点）", formatReasons(rows[1].reasons))
        assertEquals(listOf("1", "2", "-"), rows.map { formatRank(it.rank) })
    }

    @Test
    fun `詳細は Web の候補の表と同じ項目を同じ形式で出す`() {
        val lines = detailLines(buildCandidateRows(candidatesJson, metricsJson)[0])
        assertEquals(
            listOf("順位", "銘柄コード", "銘柄名", "スコア", "時価総額", "20日平均売買代金", "清原流の判定", "市場の体温", "選定理由"),
            lines.map { it.first },
        )
        assertEquals(listOf("1", "1111", "一番", "40", "12.3億円", "9500万円", "A", "hot", "per（2点）"), lines.map { it.second })
    }

    private class FakeApi(val latest: String = "[{\"run_date\":\"2026-12-18\"}]", val fail: Boolean = false) : CandidatesApi {
        var strategy: Strategy? = null
        var date: String? = null

        override fun fetchLatestRunDate(strategy: Strategy): String {
            if (fail) throw IllegalStateException("HTTP 401")
            this.strategy = strategy
            return latest
        }

        override fun fetchCandidates(strategy: Strategy, runDate: String): String {
            date = runDate
            return "[{\"code\":\"1111\",\"score\":1,\"rank\":1,\"reasons\":[],\"stocks\":{\"name\":\"一番\"}}]"
        }

        override fun fetchMetrics(runDate: String, codes: List<String>) = "[]"
    }

    @Test
    fun `最新の実行日の候補を戦略ごとに読み、無ければ「まだ候補がありません」`() {
        val api = FakeApi()
        val r = loadCandidates(api, Strategy.ENDO).getOrThrow()
        assertEquals(Strategy.ENDO, api.strategy)
        assertEquals(listOf("2026-12-18", "2026-12-18", 1), listOf(r.runDate, api.date, r.rows.size))
        assertEquals(CandidatesResult(null, emptyList()), loadCandidates(FakeApi(latest = "[]"), Strategy.KIYOHARA).getOrThrow())
        assertEquals("まだ候補がありません", CANDIDATES_EMPTY)
        assertEquals(listOf("kiyohara", "endo", "merged"), Strategy.entries.map { it.key })
        assertEquals(listOf("清原流", "遠藤流", "合流"), Strategy.entries.map { it.label })
    }

    @Test
    fun `合流を選ぶと merged で読む`() {
        val api = FakeApi()
        loadCandidates(api, Strategy.MERGED).getOrThrow()
        assertEquals(Strategy.MERGED, api.strategy)
    }

    @Test
    fun `合流の選定理由は Web と同じ日本語の形で出す`() {
        val json =
            Json.parseToJsonElement(
                "[{\"kind\":\"metric\",\"metric\":\"cash_adjusted_per\",\"points\":27.5}," +
                    "{\"kind\":\"metric\",\"metric\":\"future_score\",\"points\":21}," +
                    "{\"kind\":\"penalty\",\"metric\":\"growth_rate\",\"points\":-10}," +
                    "{\"kind\":\"future\",\"metric\":\"listed_years\",\"result\":\"当てはまる\"}," +
                    "{\"kind\":\"future\",\"metric\":\"founder_active\",\"result\":\"当てはまる\"}," +
                    "{\"kind\":\"future\",\"metric\":\"uptrend\",\"result\":\"当てはまらない\"},1,null]",
            )
        assertEquals(
            "現金を除いた PER 27.5点、将来性 21点、売上成長が下限未満 −10点／将来性: 上場 5 年以内、創業社長",
            formatMergedReasons(json),
        )
        assertEquals("", formatMergedReasons(null))
        assertEquals("", formatMergedReasons(Json.parseToJsonElement("{}")))
        assertEquals("foo", formatMergedReasons(Json.parseToJsonElement("[{\"kind\":\"metric\",\"metric\":\"foo\"}]")))
    }

    @Test
    fun `清原流と遠藤流の選定理由は今までどおり`() {
        val json = Json.parseToJsonElement("[{\"metric\":\"pbr\",\"points\":2}]")
        assertEquals("pbr（2点）", formatReasonsFor(Strategy.KIYOHARA, json))
        assertEquals("pbr（2点）", formatReasonsFor(Strategy.ENDO, json))
        assertEquals("", formatReasonsFor(Strategy.MERGED, json))
    }

    @Test
    fun `読めないときは「候補を読み込めませんでした」`() {
        assertEquals("候補を読み込めませんでした", loadCandidates(FakeApi(fail = true), Strategy.KIYOHARA).exceptionOrNull()?.message)
        assertEquals("候補を読み込めませんでした", loadCandidates(FakeApi(latest = "x"), Strategy.KIYOHARA).exceptionOrNull()?.message)
    }

    @Test
    fun `選定理由を、選んだ理由と減点に分ける`() {
        val json =
            Json.parseToJsonElement(
                """[{"kind":"metric","metric":"cash_adjusted_per","points":27.5},{"kind":"penalty","metric":"growth_rate","points":-10},
                {"kind":"future","metric":"founder_active","result":"当てはまる"},{"kind":"future","metric":"uptrend","result":"不明"},
                {"metric":"pbr","points":2},{"metric":"未知"},{"points":1},null]""",
            )
        assertEquals(
            SplitReasons("現金を除いた PER 27.5点、創業社長、PBR 2点、未知", "売上成長が下限未満 −10点"),
            splitReasons(json),
        )
        assertEquals(SplitReasons("", ""), splitReasons(null))
    }
}
