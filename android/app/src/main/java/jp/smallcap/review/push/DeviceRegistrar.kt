package jp.smallcap.review.push

/** devices への書き込み。Supabase の部分を差し替えられるようにしてある */
interface DevicesApi {
    /** fcm_token が同じ行があれば重複させない（upsert） */
    suspend fun upsert(fcmToken: String)
}

/** ログイン済みのときだけ、端末（FCM のトークン）を登録する */
class DeviceRegistrar(
    private val api: DevicesApi,
    private val isLoggedIn: suspend () -> Boolean,
) {
    /** 登録したら true。未ログイン、トークンが空、失敗のときは false（値はログに出さない） */
    suspend fun register(token: String): Boolean {
        if (token.isBlank() || !isLoggedIn()) return false
        return runCatching { api.upsert(token) }.isSuccess
    }
}
