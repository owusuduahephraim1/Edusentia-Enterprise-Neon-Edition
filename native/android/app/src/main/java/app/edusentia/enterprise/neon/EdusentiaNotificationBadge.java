package app.edusentia.enterprise.neon;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/**
 * Launcher icon badge projection for the current Edusentia device.
 *
 * The authenticated Notifications API owns server unread state. Background
 * FCM events are locally unread until the user opens Notifications / family
 * updates. Never persist any child's name, school identifier, score or token.
 * The launcher may display a number, dot, or nothing depending on OEM policy.
 *
 * IMPORTANT: Android launchers derive badges from active notifications.
 * A silent, private summary is retained while unread items remain.
 */
public final class EdusentiaNotificationBadge {
    static final String CHANNEL_ID = "edusentia_unread_badge_v1";
    static final String SUMMARY_TAG = "eds-unread-badge";
    static final int SUMMARY_ID = 1002;
    private static final String PREFS = "edusentia.native.unread.v1";
    private static final String WEB_COUNT = "serverUnread";
    private static final String PUSH_COUNT = "pendingPush";
    private static final String RECENT_PUSH_IDS = "recentFcmMessageIds";
    private static final int MAX_UNREAD = 999;

    private EdusentiaNotificationBadge() {}

    private static int clamp(int number) {
        return Math.max(0, Math.min(MAX_UNREAD, number));
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /**
     * Only the trusted-origin native WebMessage bridge may call this after the
     * authenticated school API has returned the current user's unread count.
     * Acknowledge only when that user has actually opened Notifications.
     */
    static synchronized void setServerUnread(Context context, int unread, boolean acknowledgePush) {
        SharedPreferences.Editor change = prefs(context).edit();
        // -1 means keep the most recently certified API count, used when
        // viewing family alerts whose separate inbox has no read_at column.
        if (unread >= 0) change.putInt(WEB_COUNT, clamp(unread));
        if (acknowledgePush) change.putInt(PUSH_COUNT, 0);
        change.apply();
        if (acknowledgePush) clearShownPushNotifications(context);
        render(context);
    }

    static synchronized void newPush(Context context, String fcmMessageId) {
        SharedPreferences store = prefs(context);
        SharedPreferences.Editor edit = store.edit();
        // FCM can retry a previously delivered message. Keep only a bounded
        // list of hashes, never raw payloads, student IDs or device tokens.
        if (fcmMessageId != null && !fcmMessageId.isEmpty()) {
            try {
                byte[] bytes = MessageDigest.getInstance("SHA-256")
                        .digest(fcmMessageId.getBytes(StandardCharsets.UTF_8));
                StringBuilder hash = new StringBuilder();
                for (int i = 0; i < 12; i++) {
                    hash.append(Character.forDigit((bytes[i] >>> 4) & 15, 16));
                    hash.append(Character.forDigit(bytes[i] & 15, 16));
                }
                String digest = hash.toString();
                String previous = store.getString(RECENT_PUSH_IDS, "");
                List<String> recent = new ArrayList<>();
                for (String value : previous.split(",")) {
                    if (digest.equals(value)) return; // duplicate FCM delivery
                    if (value.matches("[0-9a-f]{24}")) recent.add(value);
                }
                recent.add(digest);
                while (recent.size() > 32) recent.remove(0);
                StringBuilder compact = new StringBuilder();
                for (String value : recent) {
                    if (compact.length() > 0) compact.append(',');
                    compact.append(value);
                }
                edit.putString(RECENT_PUSH_IDS, compact.toString());
            } catch (Exception ignored) {
                // A missing SHA provider must not block genuine reminders.
            }
        }
        int pending = clamp(store.getInt(PUSH_COUNT, 0));
        edit.putInt(PUSH_COUNT, clamp(pending + 1)).apply();
        render(context);
    }

    static synchronized void clear(Context context) {
        prefs(context).edit().putInt(WEB_COUNT, 0).putInt(PUSH_COUNT, 0)
                .remove(RECENT_PUSH_IDS).apply();
        clearShownPushNotifications(context);
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.cancel(SUMMARY_TAG, SUMMARY_ID);
    }

    private static void clearShownPushNotifications(Context context) {
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        // These are the existing bounded per-category private FCM notices.
        for (String category : new String[]{"attendance", "sba", "family"}) {
            manager.cancel("eds-academic-" + category, 1001);
        }
    }

    private static void render(Context context) {
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        int count = clamp(clamp(prefs(context).getInt(WEB_COUNT, 0)) +
                clamp(prefs(context).getInt(PUSH_COUNT, 0)));
        if (count == 0) {
            manager.cancel(SUMMARY_TAG, SUMMARY_ID);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
            manager.cancel(SUMMARY_TAG, SUMMARY_ID);
            return;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID,
                    "Unread Edusentia notifications", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Private, silent launcher badge for unread school updates");
            channel.setShowBadge(true);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            channel.enableVibration(false);
            channel.setSound(null, null);
            manager.createNotificationChannel(channel);
        }

        Intent open = new Intent(context, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(context, 1002, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification summary = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_edusentia_launcher)
                .setContentTitle("Edusentia notifications")
                .setContentText(count == 1 ? "1 unread update. Sign in to view it." :
                        count + " unread updates. Sign in to view them.")
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
                .setNumber(count)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setContentIntent(tap)
                .build();
        manager.notify(SUMMARY_TAG, SUMMARY_ID, summary);
    }
}
