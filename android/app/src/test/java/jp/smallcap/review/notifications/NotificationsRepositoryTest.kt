package jp.smallcap.review.notifications

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationsRepositoryTest {
    private fun item(id: String, readAt: String?, priority: String? = "mid", type: String? = null) =
        NotificationItem(id, "t$id", null, "1111", priority, "2026-01-01", "2026-01-01T00:00:00Z", readAt, type)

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

    /** type が catalyst_tob のとき、種類のラベルは「TOB・MBO」になる */
    @Test
    fun typeLabelTob() {
        assertEquals("TOB・MBO", NotificationsRepository.typeLabel("catalyst_tob"))
    }

    /** catalyst_activist と catalyst_kiyohara_realistic のラベルが決まった文字になる */
    @Test
    fun typeLabelCatalysts() {
        assertEquals("アクティビストの大量保有", NotificationsRepository.typeLabel("catalyst_activist"))
        assertEquals("清原流（現実的）の判定変化", NotificationsRepository.typeLabel("catalyst_kiyohara_realistic"))
    }

    /** 残りの 6 種類のラベルは Web の RULE_LABELS と同じ文字になる */
    @Test
    fun typeLabelsMatchWeb() {
        assertEquals("損切り接近・割れ", NotificationsRepository.typeLabel("stop_loss"))
        assertEquals("目標価格到達", NotificationsRepository.typeLabel("target"))
        assertEquals("新規候補", NotificationsRepository.typeLabel("new_candidate"))
        assertEquals("清原流の判定変化", NotificationsRepository.typeLabel("kiyohara_change"))
        assertEquals("出来高急増", NotificationsRepository.typeLabel("volume_surge"))
        assertEquals("振り返り期日", NotificationsRepository.typeLabel("review_due"))
    }

    /** 振り返りと改善提案の依頼だけが、Web の画面を開く */
    @Test
    fun requestPathOnlyForRequests() {
        assertEquals("/reviews", NotificationsRepository.requestPath("review_due"))
        assertEquals("/proposals", NotificationsRepository.requestPath("proposal_due"))
        assertEquals(null, NotificationsRepository.requestPath("stop_loss"))
    }

    /** 知らない type や空のとき、ラベルは空になり、落ちない */
    @Test
    fun typeLabelUnknownIsEmpty() {
        assertEquals("", NotificationsRepository.typeLabel("foo"))
        assertEquals("", NotificationsRepository.typeLabel(""))
        assertEquals("", NotificationsRepository.typeLabel(null))
    }

    /** 日付・種類・優先度の順で「 ・ 」区切りになり、空のものは足されない */
    @Test
    fun metaLineOrder() {
        val n = item("a", null, "high", "catalyst_tob").copy(notifyDate = "2026-12-20")
        assertEquals("2026-12-20 ・ TOB・MBO ・ 高", NotificationsRepository.metaLine(n))
        val u = item("b", null, "high", "foo").copy(notifyDate = "2026-12-20")
        assertEquals("2026-12-20 ・ 高", NotificationsRepository.metaLine(u))
    }

    /** 「カタリスト」を選ぶと type が catalyst_ で始まる通知だけが出る */
    @Test
    fun filterCatalystOnly() {
        val items = listOf(
            item("a", null, type = "catalyst_tob"),
            item("b", null, type = "stop_loss"),
            item("c", null, type = null),
            item("d", null, type = "catalyst_activist"),
        )
        assertEquals(listOf("a", "d"), NotificationsRepository.filter(items, NotificationFilter.CATALYST).map { it.id })
        assertEquals(4, NotificationsRepository.filter(items, NotificationFilter.ALL).size)
    }

    /** 未読件数は絞り込みに関係なく全件で数える */
    @Test
    fun unreadCountIgnoresFilter() {
        val items = listOf(item("a", null, type = "catalyst_tob"), item("b", null, type = "stop_loss"))
        assertEquals(1, NotificationsRepository.filter(items, NotificationFilter.CATALYST).size)
        assertEquals(2, NotificationsRepository.unreadCount(items))
    }

    /** 「カタリスト」で 0 件のとき「カタリストの通知はありません」と出る */
    @Test
    fun emptyMessageForCatalyst() {
        assertEquals("カタリストの通知はありません", NotificationsRepository.emptyMessage(NotificationFilter.CATALYST))
        assertEquals("まだ通知はありません", NotificationsRepository.emptyMessage(NotificationFilter.ALL))
    }

    /** 読み込みに失敗したとき「通知を読めませんでした」が返り、落ちない */
    @Test
    fun loadFailureReturnsMessage() {
        val r = repo(FakeApi(fail = true)).load()
        assertTrue(r.isFailure)
        assertEquals("通知を読めませんでした", r.exceptionOrNull()?.message)
    }
}
