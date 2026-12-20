package jp.smallcap.review.hypotheses

import jp.smallcap.review.holdings.buildHoldings
import jp.smallcap.review.notifications.NotificationFilter
import jp.smallcap.review.notifications.NotificationItem
import jp.smallcap.review.notifications.NotificationsRepository
import org.junit.Assert.*
import org.junit.Test

class HypothesisDetailTest {
    private val hypJson =
        "[{\"id\":\"h1\",\"code\":\"1111\",\"body\":\"本文\\n2行目\",\"status\":\"open\"," +
            "\"created_at\":\"2026-01-31T16:00:00+00:00\",\"stocks\":{\"name\":\"テスト株\"}}]"
    private val plansJson =
        "[{\"entry_price\":1000,\"stop_loss_pct\":20,\"target_price\":1500,\"budget_jpy\":100000,\"status\":\"holding\"}]"

    @Test
    fun `仮説の詳細に、銘柄名・コード・状態・日本時間の作成日・本文と計画が入る`() {
        val d = parseHypothesisDetail(hypJson, plansJson)!!
        assertEquals("テスト株", d.name)
        assertEquals("1111", d.code)
        assertEquals("本文\n2行目", d.body)
        assertEquals("2026-02-01", d.createdDate) // UTC 16:00 は日本時間で翌日
        assertEquals(1000.0, d.plans[0].entryPrice!!, 0.0)
        assertEquals(20.0, d.plans[0].stopLossPct!!, 0.0)
        assertEquals(1500.0, d.plans[0].targetPrice!!, 0.0)
        assertEquals(100000.0, d.plans[0].budgetJpy!!, 0.0)
        assertEquals("保有中", planStatusLabel(d.plans[0].status))
        assertEquals("20%", formatStopLossPct(20.0))
    }

    @Test
    fun `状態の表示名は Web の STATUS_LABELS と同じ`() {
        assertEquals("検証中", hypothesisStatusLabel("open"))
        assertEquals("当たり", hypothesisStatusLabel("confirmed"))
        assertEquals("外れ", hypothesisStatusLabel("rejected"))
        assertEquals("終了", hypothesisStatusLabel("closed"))
    }

    @Test
    fun `作成日は日本時間の YYYY-MM-DD`() {
        assertEquals("2026-03-02", createdDateJst("2026-03-01T15:00:00.123456+00:00"))
        assertEquals("2026-03-01", createdDateJst("2026-03-01T14:59:59+00:00"))
    }

    @Test
    fun `見つからないとき・読めないときは「仮説を読み込めませんでした」`() {
        val empty =
            object : HypothesisApi {
                override fun fetchHypothesis(id: String) = "[]"

                override fun fetchPlans(hypothesisId: String) = "[]"
            }
        assertEquals("仮説を読み込めませんでした", loadHypothesisDetail(empty, "x").exceptionOrNull()?.message)
        val failing =
            object : HypothesisApi {
                override fun fetchHypothesis(id: String): String = throw IllegalStateException("HTTP 401")

                override fun fetchPlans(hypothesisId: String) = "[]"
            }
        assertEquals("仮説を読み込めませんでした", loadHypothesisDetail(failing, "x").exceptionOrNull()?.message)
    }

    @Test
    fun `読み込みに成功すると詳細が返る`() {
        val api =
            object : HypothesisApi {
                override fun fetchHypothesis(id: String) = hypJson

                override fun fetchPlans(hypothesisId: String) = plansJson
            }
        assertEquals("h1", loadHypothesisDetail(api, "h1").getOrNull()?.id)
    }

    @Test
    fun `hypothesis_break で detail に hypothesis_id があるときだけアプリ内の仮説を開く`() {
        assertEquals("h1", hypothesisIdForNotification("hypothesis_break", "{\"hypothesis_id\":\"h1\"}"))
        assertNull(hypothesisIdForNotification("hypothesis_break", "{}"))
        assertNull(hypothesisIdForNotification("hypothesis_break", null))
        assertNull(hypothesisIdForNotification("hypothesis_break", "壊れた"))
        assertNull(hypothesisIdForNotification("stop_loss", "{\"hypothesis_id\":\"h1\"}"))
    }

    @Test
    fun `保有・監視の行は仮説がつながっていれば hypothesis_id を持ち、無ければ null`() {
        val plans =
            "[{\"code\":\"1111\",\"status\":\"holding\",\"entry_price\":1000,\"stop_loss_pct\":20,\"hypothesis_id\":\"h1\"}," +
                "{\"code\":\"2222\",\"status\":\"planned\",\"entry_price\":1000,\"stop_loss_pct\":20,\"hypothesis_id\":null}]"
        val data = buildHoldings(plans, "[]")
        assertEquals("h1", data.holding[0].hypothesisId)
        assertNull(data.watching[0].hypothesisId)
    }

    @Test
    fun `通知の種類の表示名に増配・決算発表予定・仮説の破棄条件が入り、増配はカタリストに入る`() {
        assertEquals("増配", NotificationsRepository.typeLabel("catalyst_dividend"))
        assertEquals("決算発表予定", NotificationsRepository.typeLabel("earnings_date"))
        assertEquals("仮説の破棄条件", NotificationsRepository.typeLabel("hypothesis_break"))
        val div = NotificationItem("1", "t", null, null, null, null, "2026-01-01T00:00:00Z", null, "catalyst_dividend")
        val earn = div.copy(id = "2", type = "earnings_date")
        val got = NotificationsRepository.filter(listOf(div, earn), NotificationFilter.CATALYST)
        assertEquals(listOf("1"), got.map { it.id })
    }
}
