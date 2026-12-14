package jp.smallcap.review

import org.junit.Assert.assertEquals
import org.junit.Test

class SummaryFormatTest {
    @Test
    fun `12345_6 円が「12,346 円」と出る`() {
        assertEquals("12,346 円", yen(12345.6))
    }

    @Test
    fun `損益 4000 が「+4,000 円」、マイナスは「−」が付く`() {
        assertEquals("+4,000 円", signedYen(4000.0))
        assertEquals("−5,888 円", signedYen(-5888.0))
    }

    @Test
    fun `損益率 −0_074074 が「−7_4%」と出る`() {
        assertEquals("−7.4%", signedPct(-0.074074))
        assertEquals("+10.0%", signedPct(0.1))
        assertEquals("-", signedPct(null))
    }

    @Test
    fun `候補が「今日の新規候補 3 件（2026-12-12）」と出る`() {
        assertEquals("今日の新規候補 3 件（2026-12-12）", candidateText(3, "2026-12-12"))
    }
}
