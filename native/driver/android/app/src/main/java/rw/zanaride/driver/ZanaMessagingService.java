package rw.zanaride.driver;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * Rings the phone for an incoming Zana call even when the app is closed or the
 * screen is locked. The server sends a data-only, high-priority push; this
 * service turns it into a full-screen call notification that rings like a phone
 * call and opens the app on the answer screen.
 */
public class ZanaMessagingService extends FirebaseMessagingService {

    static final String CHANNEL_ID = "zana_calls";
    static final String EXTRA_CALL_ID = "zana_call_id";
    static final String EXTRA_CALLER = "zana_caller";
    static final String EXTRA_ACTION = "zana_call_action";
    static final long RING_MS = 30_000L;
    static final String REQUEST_CHANNEL_ID = "zana_requests";
    static final int REQUEST_NOTIFICATION_ID = 7999;

    @Override
    public void onMessageReceived(RemoteMessage message) {
        Map<String, String> data = message.getData();
        String type = data.get("type");
        if ("incoming_call".equals(type)) {
            showIncomingCall(data);
        } else if ("new_request".equals(type)) {
            showNewRequest(data);
        } else if ("call_ended".equals(type)) {
            String callId = data.get("callId");
            if (callId != null) {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.cancel(notificationId(callId));
            }
        } else {
            super.onMessageReceived(message);
        }
    }

    static int notificationId(String callId) {
        return 7000 + (callId.hashCode() & 0xFFFF);
    }

    private void ensureChannel(NotificationManager nm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Calls", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Incoming Zana calls");
        Uri ringtone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        channel.setSound(ringtone, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{0, 700, 400, 700, 1200});
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(channel);
    }

    private PendingIntent openApp(String callId, String caller, String action, int requestCode) {
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        intent.putExtra(EXTRA_CALL_ID, callId);
        intent.putExtra(EXTRA_CALLER, caller);
        if (action != null) intent.putExtra(EXTRA_ACTION, action);
        return PendingIntent.getActivity(this, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void showIncomingCall(Map<String, String> data) {
        String callId = data.get("callId");
        if (callId == null) return;
        String caller = data.get("callerName");
        if (caller == null || caller.trim().isEmpty()) caller = "Zana";

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        ensureChannel(nm);

        int id = notificationId(callId);
        PendingIntent full = openApp(callId, caller, null, id);
        PendingIntent answer = openApp(callId, caller, "answer", id + 1);

        // Decline must reach the server so the caller sees it: open the app in decline mode.
        PendingIntent decline = openApp(callId, caller, "decline", id + 2);

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle("Incoming Zana call")
                .setContentText(caller + " is calling")
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(true)
                .setTimeoutAfter(RING_MS)
                .setContentIntent(full)
                .setFullScreenIntent(full, true)
                .addAction(0, "Decline", decline)
                .addAction(0, "Answer", answer);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            b.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE));
            b.setVibrate(new long[]{0, 700, 400, 700, 1200});
        }

        Notification n = b.build();
        n.flags |= Notification.FLAG_INSISTENT; // keep ringing until answered or timed out
        nm.notify(id, n);
    }

    private void ensureRequestChannel(NotificationManager nm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (nm.getNotificationChannel(REQUEST_CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(REQUEST_CHANNEL_ID, "New requests", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("New ride and delivery requests");
        channel.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{0, 500, 250, 500, 250, 500});
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(channel);
    }

    /** A new ride or delivery request while the app is closed, in the background or the screen is off. */
    private void showNewRequest(Map<String, String> data) {
        if (MainActivity.inForeground) return; // the app plays its own sound
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        ensureRequestChannel(nm);
        String title = data.get("title");
        String body = data.get("body");
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        intent.putExtra(MainActivity.EXTRA_NEW_REQUEST, true);
        PendingIntent open = PendingIntent.getActivity(this, REQUEST_NOTIFICATION_ID, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, REQUEST_CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle(title == null || title.isEmpty() ? "New request" : title)
                .setContentText(body == null ? "Open Zana Driver to accept" : body)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setTimeoutAfter(20_000L)
                .setContentIntent(open)
                .setFullScreenIntent(open, true);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            b.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM));
            b.setVibrate(new long[]{0, 500, 250, 500, 250, 500});
        }
        nm.notify(REQUEST_NOTIFICATION_ID, b.build());
    }
}
