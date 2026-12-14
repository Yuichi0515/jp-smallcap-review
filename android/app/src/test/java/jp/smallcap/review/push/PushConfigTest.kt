package jp.smallcap.review.push

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PushConfigTest {
    @Test
    fun `Firebase の値が 4 つそろっているときだけ設定ありと判定する`() {
        assertTrue(PushConfig.isConfigured("p", "a", "k", "s"))
    }

    @Test
    fun `Firebase の値が 1 つでも空なら初期化しない`() {
        assertFalse(PushConfig.isConfigured("", "a", "k", "s"))
        assertFalse(PushConfig.isConfigured("p", " ", "k", "s"))
        assertFalse(PushConfig.isConfigured("p", "a", "", "s"))
        assertFalse(PushConfig.isConfigured("p", "a", "k", ""))
    }

    @Test
    fun `設定が無いとき通知の設定がありませんと出す`() {
        assertEquals("通知の設定がありません", PushConfig.banner(configured = false, permissionDenied = false))
    }

    @Test
    fun `許可を断られたとき通知が許可されていませんと出す`() {
        assertEquals("通知が許可されていません", PushConfig.banner(configured = true, permissionDenied = true))
    }

    @Test
    fun `問題が無ければ案内は出さない`() = assertNull(PushConfig.banner(true, false))
}
