package jp.smallcap.review.candidates

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CandidatesTest {
    @Test
    fun `金額は億円・万円で表示する（Web の formatYen と同じ文字）`() {
        assertEquals("12.3億円", formatYenJa(1_234_500_000.0))
        assertEquals("3億円", formatYenJa(300_000_000.0))
        assertEquals("9500万円", formatYenJa(95_000_000.0))
        assertEquals("1.3万円", formatYenJa(12_500.0))
        assertEquals("500円", formatYenJa(500.0))
        assertEquals("-2.5億円", formatYenJa(-250_000_000.0))
        assertEquals("-", formatYenJa(null))
        assertEquals("-", formatYenJa(Double.NaN))
    }

    @Test
    fun `スコアは小数 1 桁で表示し、null は -`() {
        assertEquals("12.3", formatScore(12.34))
        assertEquals("5", formatScore(5.0))
        assertEquals("-", formatScore(null))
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
        assertEquals("一番", rows[0].name)
        assertEquals("二番", rows[1].name)
        assertEquals("12.3億円", formatYenJa(rows[0].marketCap))
        assertEquals("9500万円", formatYenJa(rows[0].avgTurnover20d))
        assertEquals("A", rows[0].kiyoharaLevel)
        assertEquals("hot", rows[0].temperature)
        assertNull(rows[1].marketCap)
        assertEquals("30.3", formatScore(rows[1].score))
        assertEquals("pbr（1.5点）", formatReasons(rows[1].reasons))
        assertEquals("-", formatRank(rows[2].rank))
        assertEquals("1", formatRank(rows[0].rank))
    }

    @Test
    fun `詳細は Web の候補の表と同じ項目を出す`() {
        val r = buildCandidateRows(candidatesJson, metricsJson)[0]
        assertEquals(
            listOf("順位", "銘柄コード", "銘柄名", "スコア", "時価総額", "20日平均売買代金", "清原流の判定", "市場の体温", "選定理由"),
            detailLines(r).map { it.first },
        )
        assertEquals("per（2点）", detailLines(r).last().second)
    }

    private class FakeApi(
        val latest: String = "[{\"run_date\":\"2026-12-18\"}]",
        val fail: Boolean = false,
    ) : CandidatesApi {
        var requestedStrategy: Strategy? = null
        var requestedDate: String? = null

        override fun fetchLatestRunDate(strategy: Strategy): String {
            if (fail) throw IllegalStateException("HTTP 401")
            requestedStrategy = strategy
            return latest
        }

        override fun fetchCandidates(strategy: Strategy, runDate: String): String {
            requestedDate = runDate
            return "[{\"code\":\"1111\",\"score\":1,\"rank\":1,\"reasons\":[],\"stocks\":{\"name\":\"一番\"}}]"
        }

        override fun fetchMetrics(runDate: String, codes: List<String>) = "[]"
    }

    @Test
    fun `最新の実行日の候補を戦略ごとに読む`() {
        val api = FakeApi()
        val r = loadCandidates(api, Strategy.ENDO).getOrThrow()
        assertEquals(Strategy.ENDO, api.requestedStrategy)
        assertEquals("2026-12-18", r.runDate)
        assertEquals("2026-12-18", api.requestedDate)
        assertEquals(1, r.rows.size)
    }

    @Test
    fun `候補が無いときは実行日なし・行なしで「まだ候補がありません」`() {
        val r = loadCandidates(FakeApi(latest = "[]"), Strategy.KIYOHARA).getOrThrow()
        assertNull(r.runDate)
        assertEquals(0, r.rows.size)
        assertEquals("まだ候補がありません", CANDIDATES_EMPTY)
    }

    @Test
    fun `読めないときは「候補を読み込めませんでした」`() {
        assertEquals("候補を読み込めませんでした", loadCandidates(FakeApi(fail = true), Strategy.KIYOHARA).exceptionOrNull()?.message)
        assertEquals("候補を読み込めませんでした", loadCandidates(FakeApi(latest = "x"), Strategy.KIYOHARA).exceptionOrNull()?.message)
    }

    @Test
    fun `戦略は清原流・遠藤流の順で、Web と同じキーを使う`() {
        assertEquals(listOf("kiyohara", "endo"), Strategy.entries.map { it.key })
        assertEquals(listOf("清原流", "遠藤流"), Strategy.entries.map { it.label })
    }
}
