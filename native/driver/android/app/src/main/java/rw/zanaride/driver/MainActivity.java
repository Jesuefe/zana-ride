package rw.zanaride.driver;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.Settings;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.PermissionRequest;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {

    private static final String BASE_URL = "https://driver.zanaride.rw";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handleCallIntent(getIntent(), true);
        askFullScreenCallPermissionOnce();

        // No scrollbars or edge-glow in the WebView; content still scrolls.
        getBridge().getWebView().setVerticalScrollBarEnabled(false);
        getBridge().getWebView().setHorizontalScrollBarEnabled(false);
        getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);

        // Extend Capacitor's own chrome client rather than replacing it.
        // This keeps file chooser behavior while granting permissions needed
        // by the app's voice/video features.
        getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> request.grant(request.getResources()));
            }
        });
    }

    // Android 14+ can switch off the full-screen call screen for apps not installed
    // from Play. Without it the call only rings; ask the user once to allow it.
    private void askFullScreenCallPermissionOnce() {
        if (Build.VERSION.SDK_INT < 34) return;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || nm.canUseFullScreenIntent()) return;
            SharedPreferences sp = getSharedPreferences("zana_prefs", MODE_PRIVATE);
            if (sp.getBoolean("fsi_asked", false)) return;
            sp.edit().putBoolean("fsi_asked", true).apply();
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getPackageName())));
                } catch (Exception ignored) { }
            }, 5000);
        } catch (Exception ignored) { }
    }

    // A call notification was tapped (or its Answer button pressed): wake the
    // screen over the lock screen, silence the ring and open the web app on the
    // call link it already knows how to answer.
    private void handleCallIntent(Intent intent, boolean coldStart) {
        if (intent == null) return;
        final String callId = intent.getStringExtra(ZanaMessagingService.EXTRA_CALL_ID);
        if (callId == null) return;
        final String caller = intent.getStringExtra(ZanaMessagingService.EXTRA_CALLER);
        final String action = intent.getStringExtra(ZanaMessagingService.EXTRA_ACTION);
        intent.removeExtra(ZanaMessagingService.EXTRA_CALL_ID);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(ZanaMessagingService.notificationId(callId));

        final String url = BASE_URL + "/?call=" + Uri.encode(callId)
                + "&caller=" + Uri.encode(caller == null ? "" : caller)
                + ("answer".equals(action) ? "&answer=1" : "")
                + ("decline".equals(action) ? "&decline=1" : "");
        // On a cold start Capacitor is still loading its own start page, so wait
        // for it before sending the web view to the call.
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            try { getBridge().getWebView().loadUrl(url); } catch (Exception ignored) { }
        }, coldStart ? 1800 : 0);
        // Declined from the notification: let the web app tell the server, then step back out of the way.
        if ("decline".equals(action)) {
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                try { moveTaskToBack(true); } catch (Exception ignored) { }
            }, coldStart ? 5000 : 3000);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleCallIntent(intent, false);
    }
}
