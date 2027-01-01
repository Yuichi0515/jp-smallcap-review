package jp.smallcap.review.push

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import jp.smallcap.review.MainActivity
import jp.smallcap.review.R

/** 受け取った通知を通知領域に出す。タップすると「通知」タブか、open で指定された画面が開く */
object PushNotifier {
    const val CHANNEL_ID = "daily_notifications"

    fun show(context: Context, title: String?, body: String?, open: String? = null) {
        if (title.isNullOrBlank() && body.isNullOrBlank()) return
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "日次の通知", NotificationManager.IMPORTANCE_DEFAULT),
        )
        val intent =
            Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                if (open == null) putExtra(MainActivity.EXTRA_OPEN_NOTIFICATIONS, true) else putExtra(MainActivity.EXTRA_OPEN, open)
            }
        val pending =
            PendingIntent.getActivity(
                context,
                // 番号が同じだと、先に出した通知の開き先まで書き換わる
                open.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        val notification =
            NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_notify)
                .setContentTitle(title)
                .setContentText(body)
                .setContentIntent(pending)
                .setAutoCancel(true)
                .build()
        manager.notify(System.currentTimeMillis().toInt(), notification)
    }
}
