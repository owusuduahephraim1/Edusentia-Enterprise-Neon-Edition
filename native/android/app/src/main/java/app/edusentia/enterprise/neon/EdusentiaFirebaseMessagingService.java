package app.edusentia.enterprise.neon;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * Native FCM transport. Firebase auto-init remains disabled until explicit
 * per-device user consent. The signed candidate enables the receiver only
 * after protected provider, tenant and backend delivery activation.
 * Never includes a learner's name, scores, or any school private record.
 */
public final class EdusentiaFirebaseMessagingService extends FirebaseMessagingService {
    static final String CHANNEL_ID = "edusentia_academic_reminders_v1";
    private static final String CHANNEL_NAME = "Academic task reminders";

    @Override
    public void onNewToken(String token) {
        super.onNewToken(token);
        // Never store, log or forward raw FCM tokens in the background.
        // Mark a boolean for next authenticated foreground reconciliation.
        // The official WebView opt-in bridge fetches the refreshed token and
        // confirms backend enrollment before clearing this flag.
        getSharedPreferences("edusentia.native.push.v1", MODE_PRIVATE).edit()
                .putBoolean("needsRebind", true).apply();
    }

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        // FCM data messages require an explicit approved type. Never trust a
        // remote title, body, web URL, class name, learner identity or marks.
        final Map<String,String> data = remoteMessage.getData();
        if (data == null || !"1".equals(data.get("v"))) return;
        final String category = data.get("category");
        if (!"attendance".equals(category) && !"sba".equals(category)
                && !"family".equals(category)) return;
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return;

        final String title = "attendance".equals(category)
                ? "Edusentia attendance reminder"
                : ("sba".equals(category) ? "Edusentia assessment reminder"
                : "Edusentia family update");
        final String description = "family".equals(category)
                ? "A school update is available. Sign in to view it."
                : "Open Edusentia to review your assigned tasks.";
        final NotificationManager manager =
            (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID,
                    CHANNEL_NAME, NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("School work assigned to your signed-in Edusentia account");
            // Android 8+ launcher support; an existing channel's user-chosen
            // badge setting cannot be overridden by an app update.
            channel.setShowBadge(true);
            manager.createNotificationChannel(channel);
        }

        final Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        final PendingIntent pending = PendingIntent.getActivity(this,
                1001, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        final Notification message = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_edusentia_launcher)
                .setContentTitle(title)
                .setContentText(description)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true)
                .setContentIntent(pending)
                .build();
        manager.notify("eds-academic-"+category, 1001, message);
        // The launcher icon's unread count is maintained separately from
        // actual in-app unread records. Never trust remote payload numbers.
        EdusentiaNotificationBadge.newPush(this, remoteMessage.getMessageId());
    }
}
