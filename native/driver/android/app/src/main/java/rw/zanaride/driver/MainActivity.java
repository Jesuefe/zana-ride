package rw.zanaride.driver;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.PowerManager;
import android.webkit.JavascriptInterface;
import android.provider.Settings;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.PermissionRequest;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {

    private PermissionRequest pendingWebPermission;

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != 7421 || pendingWebPermission == null) return;
        PermissionRequest req = pendingWebPermission;
        pendingWebPermission = null;
        boolean cameraOk = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        try {
            if (cameraOk) req.grant(req.getResources()); else req.deny();
        } catch (Exception ignored) { }
    }

    private static final String BASE_URL = "https://driver.zanaride.rw";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handleCallIntent(getIntent(), true);
        handleRequestIntent(getIntent());
        askFullScreenCallPermissionOnce();
        getBridge().getWebView().addJavascriptInterface(new ZanaNative(), "ZanaNative");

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
                runOnUiThread(() -> {
                    // Granting the web permission is not enough: Android also needs
                    // the app's own CAMERA / microphone permission, or the camera
                    // opens black. Ask for it first, then grant the web request.
                    ArrayList<String> missing = new ArrayList<>();
                    for (String r : request.getResources()) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)
                                && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                            missing.add(Manifest.permission.CAMERA);
                        }
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)
                                && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                            missing.add(Manifest.permission.RECORD_AUDIO);
                        }
                    }
                    if (missing.isEmpty()) {
                        request.grant(request.getResources());
                    } else {
                        pendingWebPermission = request;
                        ActivityCompat.requestPermissions(MainActivity.this, missing.toArray(new String[0]), 7421);
                    }
                });
            }
        });
    }


    // Online/background support, called from the web app (window.ZanaNative).
    private volatile boolean driverOnline = false;

    public class ZanaNative {
        @JavascriptInterface
        public void setOnline(boolean online) {
            driverOnline = online;
            try {
                Intent svc = new Intent(MainActivity.this, ZanaOnlineService.class);
                if (online) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(svc); else startService(svc);
                } else {
                    svc.setAction(ZanaOnlineService.ACTION_STOP);
                    startService(svc);
                }
            } catch (Exception ignored) { }
        }

        // The installed build, so the web app can tell the driver when a newer one exists.
        @JavascriptInterface
        public int getVersionCode() {
            try {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                return (int) (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? pi.getLongVersionCode() : pi.versionCode);
            } catch (Exception e) { return 0; }
        }

        @JavascriptInterface
        public String getVersionName() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
        }

        // Opens the new APK download in the system browser (which hands it to the installer).
        @JavascriptInterface
        public void openUrl(String url) {
            try {
                if (url == null || !url.startsWith("https://")) return;
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Exception ignored) { }
        }

        // A new request arrived while the app is in the background: show it.
        @JavascriptInterface
        public void bringToFront() {
            try {
                Intent i = new Intent(MainActivity.this, MainActivity.class);
                i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(i);
            } catch (Exception ignored) { }
        }

        // Asks (once each) for display-over-apps and for exemption from battery saving.
        @JavascriptInterface
        public void ensureBackgroundSetup() {
            runOnUiThread(() -> {
                try {
                    SharedPreferences sp = getSharedPreferences("zana_prefs", MODE_PRIVATE);
                    if (!Settings.canDrawOverlays(MainActivity.this) && !sp.getBoolean("overlay_asked", false)) {
                        sp.edit().putBoolean("overlay_asked", true).apply();
                        startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())));
                        return;
                    }
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName()) && !sp.getBoolean("battery_asked", false)) {
                        sp.edit().putBoolean("battery_asked", true).apply();
                        startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
                    }
                } catch (Exception ignored) { }
            });
        }
    }

    // Keep the web app's timers and socket running while a driver is online
    // and the screen is off or another app is in front.
    // True while the app is on screen; the web app plays its own sounds then.
    static volatile boolean inForeground = false;

    @Override
    public void onResume() {
        super.onResume();
        inForeground = true;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(ZanaMessagingService.REQUEST_NOTIFICATION_ID);
        } catch (Exception ignored) { }
    }

    @Override
    public void onPause() {
        super.onPause();
        inForeground = false;
        if (driverOnline) {
            try { getBridge().getWebView().resumeTimers(); } catch (Exception ignored) { }
        }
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
        handleRequestIntent(intent);
    }

    public static final String EXTRA_NEW_REQUEST = "zana_new_request";

    // A new ride/delivery request woke the phone: show the app over the lock
    // screen (like a call) so the driver sees the offer cards straight away.
    private void handleRequestIntent(Intent intent) {
        if (intent == null || !intent.getBooleanExtra(EXTRA_NEW_REQUEST, false)) return;
        intent.removeExtra(EXTRA_NEW_REQUEST);
        setOverLockScreen(true);
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(7999);
        } catch (Exception ignored) { }
    }

    private void setOverLockScreen(boolean on) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(on);
                setTurnScreenOn(on);
            } else if (on) {
                getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                        | android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
            } else {
                getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                        | android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
            }
        } catch (Exception ignored) { }
    }

    @Override
    public void onStop() {
        super.onStop();
        // Only stay over the lock screen while the offer is on screen.
        setOverLockScreen(false);
    }
}
