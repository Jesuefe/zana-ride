package rw.zanaride.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.BitmapFactory;
import android.widget.RemoteViews;
import android.graphics.drawable.Icon;
import android.os.Build;

import androidx.annotation.RequiresApi;
import androidx.core.app.NotificationCompat;

import java.util.Map;

/**
 * The live trip card: "Pickup in 2 min", plate and car, and a bar with a car that moves toward the
 * rider. The server pushes small data messages as the driver approaches; this draws them.
 * On Android 16 and newer it uses the system's progress-centred notification (a live update on
 * the lock screen and status bar). On older phones it is an ongoing notification with a progress bar.
 */
final class ZanaTripLive {
    static final String CHANNEL_ID = "zana_trip_live";
    private static final int GREEN = Color.parseColor("#1A9E7A");

    private ZanaTripLive() {}

    static int notificationId(String tripId) {
        return 8000 + (tripId.hashCode() & 0xFFFF);
    }

    private static void ensureChannel(NotificationManager nm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel c = new NotificationChannel(CHANNEL_ID, "Your ride", NotificationManager.IMPORTANCE_DEFAULT);
        c.setDescription("Live updates while your driver is on the way");
        c.setSound(null, null);
        c.enableVibration(false);
        c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(c);
    }

    static void show(Context ctx, Map<String, String> d) {
        String tripId = d.get("tripId");
        if (tripId == null) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        // The user may have switched notifications off; never crash over it.
        try {
            ensureChannel(nm);
            String title = orElse(d.get("title"), "Your Zana ride");
            String text = orElse(d.get("text"), "");
            int progress = clamp(parseInt(d.get("progress"), 0), 0, 100);
            String eta = d.get("eta");
            String chip = (eta == null || eta.isEmpty()) ? null : eta + " min";

            Intent open = new Intent(ctx, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent tap = PendingIntent.getActivity(ctx, notificationId(tripId), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

            Notification n = Build.VERSION.SDK_INT >= 36
                    ? Modern.build(ctx, title, text, progress, chip, tap)
                    : legacy(ctx, title, text, progress, chip, tap);
            nm.notify(notificationId(tripId), n);
        } catch (Exception ignored) {
            // A failed card must never take the app down.
        }
    }

    static void end(Context ctx, String tripId) {
        if (tripId == null) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(notificationId(tripId));
    }

    private static RemoteViews card(Context ctx, String title, String text, int progress, String chip) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.live_card);
        v.setTextViewText(R.id.live_title, title);
        v.setTextViewText(R.id.live_text, text);
        v.setTextViewText(R.id.live_eta, chip == null ? "" : chip);
        v.setProgressBar(R.id.live_bar, 100, progress, false);
        return v;
    }

    private static Notification legacy(Context ctx, String title, String text, int progress, String chip, PendingIntent tap) {
        RemoteViews card = card(ctx, title, text, progress, chip);
        return new NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_zana)
                .setLargeIcon(BitmapFactory.decodeResource(ctx.getResources(), R.drawable.zana_logo_card))
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
                .setCustomContentView(card)
                .setCustomBigContentView(card)
                .setProgress(100, progress, false)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setColor(GREEN)
                .setContentIntent(tap)
                .build();
    }

    /** Android 16+ only. Kept in its own class so older phones never load it. */
    @RequiresApi(api = 36)
    private static final class Modern {
        static Notification build(Context ctx, String title, String text, int progress, String chip, PendingIntent tap) {
            Notification.ProgressStyle style = new Notification.ProgressStyle()
                    .setStyledByProgress(true)
                    .setProgress(progress)
                    .setProgressTrackerIcon(Icon.createWithResource(ctx, R.drawable.ic_live_car))
                    .addProgressSegment(new Notification.ProgressStyle.Segment(100).setColor(GREEN))
                    .addProgressPoint(new Notification.ProgressStyle.Point(100).setColor(GREEN));
            Notification.Builder b = new Notification.Builder(ctx, CHANNEL_ID)
                    .setSmallIcon(Icon.createWithResource(ctx, R.drawable.ic_stat_zana))
                    .setLargeIcon(Icon.createWithResource(ctx, R.drawable.zana_logo_card))
                    .setContentTitle(title)
                    .setContentText(text)
                    .setStyle(style)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setCategory(Notification.CATEGORY_PROGRESS)
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .setColor(GREEN)
                    .setContentIntent(tap);
            // Set through the extras the system reads, so this compiles on any SDK 36 revision.
            android.os.Bundle extras = new android.os.Bundle();
            extras.putBoolean("android.requestPromotedOngoing", true);
            if (chip != null) extras.putString("android.shortCriticalText", chip);
            b.addExtras(extras);
            return b.build();
        }
    }

    private static String orElse(String v, String fallback) { return v == null || v.trim().isEmpty() ? fallback : v; }
    private static int parseInt(String v, int fallback) { try { return Integer.parseInt(v); } catch (Exception e) { return fallback; } }
    private static int clamp(int v, int a, int b) { return Math.max(a, Math.min(b, v)); }
}
