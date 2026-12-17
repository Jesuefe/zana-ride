package rw.zanaride.app;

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
import android.graphics.Color;
import android.view.View;
import android.view.Window;
import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.PermissionRequest;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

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

    private static final String BASE_URL = "https://app.zanaride.rw";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handleCallIntent(getIntent(), true);
        askFullScreenCallPermissionOnce();

        // QA M-01: on Android 15+ the app draws edge to edge under a transparent status bar
        // and the icons defaulted to white, so on the app's light screens the clock and
        // signal vanished. The app is light, so ask for dark status and navigation icons.
        Window window = getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        WindowInsetsControllerCompat insets = WindowCompat.getInsetsController(window, window.getDecorView());
        insets.setAppearanceLightStatusBars(true);
        insets.setAppearanceLightNavigationBars(true);

        // No scrollbars or edge-glow in the WebView; content still scrolls.
        getBridge().getWebView().setVerticalScrollBarEnabled(false);
        getBridge().getWebView().setHorizontalScrollBarEnabled(false);
        getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);

        // See the driver app's MainActivity for why this extends Capacitor's
        // own chrome client instead of replacing it: doing otherwise breaks
        // every photo upload in the app (package photos, later a profile
        // picture) with no visible error.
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
