package jp.smallcap.review

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ConfigTest {
    @Test
    fun `SUPABASE_URL が空のとき案内の文を返す`() {
        assertEquals(
            "設定がありません（local.properties を確認してください）",
            Config.validate("", "key"),
        )
    }

    @Test
    fun `SUPABASE_PUBLISHABLE_KEY が空のとき案内の文を返す`() {
        assertEquals(Config.MISSING_MESSAGE, Config.validate("https://x.supabase.co", ""))
    }

    @Test
    fun `両方あるとき null を返す`() {
        assertNull(Config.validate("https://x.supabase.co", "key"))
    }

    @Test
    fun `WEB_URL の末尾と path の先頭の スラッシュ が重ならない`() {
        assertEquals(
            "https://example.vercel.app/stocks/1234",
            Config.webUrl("https://example.vercel.app/", "/stocks/1234"),
        )
        assertEquals(
            "https://example.vercel.app/stocks/1234",
            Config.webUrl("https://example.vercel.app", "stocks/1234"),
        )
    }

    @Test
    fun `WEB_URL が空のとき null を返す`() {
        assertNull(Config.webUrl("", "/stocks/1234"))
    }

    @Test
    fun `web の tests expected の m3_plan json を読める`() {
        val root = System.getProperty("repoRoot")
        val f = File(root, "web/tests/expected/m3_plan.json")
        assertTrue("読めません: ${f.path}", f.isFile && f.readText().isNotBlank())
    }
}
