package jp.smallcap.review.push

import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private class FakeDevicesApi(private val fail: Boolean = false) : DevicesApi {
    val tokens = mutableListOf<String>()

    override suspend fun upsert(fcmToken: String) {
        if (fail) error("失敗")
        tokens += fcmToken
    }
}

class DeviceRegistrarTest {
    @Test
    fun `ログイン済みならトークンを 1 回登録する`() = runTest {
        val api = FakeDevicesApi()
        val ok = DeviceRegistrar(api) { true }.register("tok-1")
        assertTrue(ok)
        assertEquals(listOf("tok-1"), api.tokens)
    }

    @Test
    fun `未ログインなら登録しない`() = runTest {
        val api = FakeDevicesApi()
        val ok = DeviceRegistrar(api) { false }.register("tok-1")
        assertFalse(ok)
        assertEquals(emptyList<String>(), api.tokens)
    }

    @Test
    fun `登録に失敗しても落ちずに false を返す`() = runTest {
        assertFalse(DeviceRegistrar(FakeDevicesApi(fail = true)) { true }.register("tok-1"))
    }
}
