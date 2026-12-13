package rw.zanaride.driver;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Handles the Decline button on the call notification: stops the ringing. */
public class ZanaCallActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String callId = intent.getStringExtra(ZanaMessagingService.EXTRA_CALL_ID);
        if (callId == null) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(ZanaMessagingService.notificationId(callId));
    }
}
