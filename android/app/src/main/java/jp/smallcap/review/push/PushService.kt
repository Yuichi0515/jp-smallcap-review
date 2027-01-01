package jp.smallcap.review.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import jp.smallcap.review.MainActivity
import jp.smallcap.review.SmallcapApp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/** FCM の受信。前面にいるときも、タイトルと本文を通知領域に出す */
class PushService : FirebaseMessagingService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNewToken(token: String) {
        // ログイン済みなら新しいトークンを登録する（トークンの値はログに出さない）
        val app = application as SmallcapApp
        scope.launch { app.deviceRegistrar()?.register(token) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val n = message.notification ?: return
        PushNotifier.show(this, n.title, n.body, message.data[MainActivity.EXTRA_OPEN])
    }
}
