package jp.smallcap.review.notifications

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationsRepositoryTest {
    private fun item(id: String, readAt: String?, priority: String? = "mid") =
        NotificationItem(id, "t$id", null, "1111", priority, "2026-01-01", "2026-01-01T00:00:00Z", readAt)

    private class FakeApi(val fail: Boolean = false) : NotificationsApi {
        val reads = mutableListOf<String>()
        var allRead = false

        override fun fetch(limit: Int): List<NotificationItem> {
            if (fail) throw RuntimeException("boom")
            return emptyList()
        }

        override fun markRead(id: String, readAt: String) {
            reads += id
        }

        override fun markAllRead(readAt: String) {
            allRead = true
        }
    }

    private fun repo(api: NotificationsApi) = NotificationsRepository(api) { "2026-02-02T00:00:00Z" }

    /** 未読 2 件・既読 1 件のとき未読の数が 2 になる */
    @Test
    fun unreadCountIsTwo() {
        val items = listOf(item("a", null), item("b", null), item("c", "x"))
        assertEquals(2, NotificationsRepository.unreadCount(items))
    }

    /** 優先度 high が『高』、mid が『中』、low が『低』になる */
    @Test
    fun priorityLabels() {
        assertEquals("高", NotificationsRepository.priorityLabel("high"))
        assertEquals("中", NotificationsRepository.priorityLabel("mid"))
        assertEquals("低", NotificationsRepository.priorityLabel("low"))
    }

    /** 行をタップすると read_at が現在時刻になる */
    @Test
    fun markReadSetsNow() {
        val api = FakeApi()
        val out = repo(api).markRead(listOf(item("a", null), item("b", null)), "a")
        assertEquals("2026-02-02T00:00:00Z", out[0].readAt)
        assertNull(out[1].readAt)
        assertEquals(listOf("a"), api.reads)
    }

    /** 「すべて既読にする」で未読がすべて既読になる */
    @Test
    fun markAllRead() {
        val api = FakeApi()
        val out = repo(api).markAllRead(listOf(item("a", null), item("b", "x")))
        assertTrue(api.allRead)
        assertEquals(0, NotificationsRepository.unreadCount(out))
        assertEquals("x", out[1].readAt)
    }

    /** 読み込みに失敗したとき「通知を読めませんでした」が返り、落ちない */
    @Test
    fun loadFailureReturnsMessage() {
        val r = repo(FakeApi(fail = true)).load()
        assertTrue(r.isFailure)
        assertEquals("通知を読めませんでした", r.exceptionOrNull()?.message)
    }
}
