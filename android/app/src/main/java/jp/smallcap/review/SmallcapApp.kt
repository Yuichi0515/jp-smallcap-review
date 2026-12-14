package jp.smallcap.review

import android.app.Application
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import io.github.jan.supabase.auth.auth
import jp.smallcap.review.push.DeviceRegistrar
import jp.smallcap.review.push.PushConfig
import jp.smallcap.review.push.SupabaseDevicesApi

/** アプリ全体で、Supabase のクライアント（同じセッション）と Firebase の初期化を持つ */
class SmallcapApp : Application() {
    val supabase by lazy {
        createSupabaseClientOrNull(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY)
    }

    /** Firebase を初期化できたら true。google-services.json は使わず、値は local.properties から */
    var pushConfigured: Boolean = false
        private set

    override fun onCreate() {
        super.onCreate()
        pushConfigured =
            PushConfig.isConfigured(
                BuildConfig.FIREBASE_PROJECT_ID,
                BuildConfig.FIREBASE_APP_ID,
                BuildConfig.FIREBASE_API_KEY,
                BuildConfig.FIREBASE_SENDER_ID,
            )
        if (pushConfigured && FirebaseApp.getApps(this).isEmpty()) {
            val options =
                FirebaseOptions.Builder()
                    .setProjectId(BuildConfig.FIREBASE_PROJECT_ID)
                    .setApplicationId(BuildConfig.FIREBASE_APP_ID)
                    .setApiKey(BuildConfig.FIREBASE_API_KEY)
                    .setGcmSenderId(BuildConfig.FIREBASE_SENDER_ID)
                    .build()
            FirebaseApp.initializeApp(this, options)
        }
    }

    /** 設定が空なら null。ログイン済みかは、保存されたセッションで確かめる */
    fun deviceRegistrar(): DeviceRegistrar? {
        val client = supabase ?: return null
        val api =
            SupabaseDevicesApi(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY) {
                client.auth.currentAccessTokenOrNull()
            }
        return DeviceRegistrar(api) {
            client.auth.awaitInitialization()
            client.auth.currentSessionOrNull() != null
        }
    }
}
