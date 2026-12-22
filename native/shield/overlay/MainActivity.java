package rw.zanaride.shield;

import android.Manifest;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * Zana Shield: a view-only monitor. This activity only hosts the bundled screen, hands the phone's
 * push address to it, asks for the fingerprint lock, and opens over the lock screen for an urgent alert.
 */
public class MainActivity extends BridgeActivity {

    static final String EXTRA_ALERT = "shield_alert";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().getWebView().addJavascriptInterface(new Native(), "ShieldNative");
        handleAlertIntent(getIntent());

        Window window = getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        WindowInsetsControllerCompat insets = WindowCompat.getInsetsController(window, window.getDecorView());
        insets.setAppearanceLightStatusBars(false);
        insets.setAppearanceLightNavigationBars(false);

        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7001);
        }
        ShieldMessagingService.fetchToken(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAlertIntent(intent);
    }

    /** An urgent alert opens the app over the lock screen and wakes the display. */
    private void handleAlertIntent(Intent intent) {
        if (intent == null || !intent.getBooleanExtra(EXTRA_ALERT, false)) return;
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(false);
            setTurnScreenOn(false);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        ShieldMessagingService.clearAlerts(this);
    }

    public class Native {
        /** The phone's push address, or empty until Firebase has handed one out. */
        @JavascriptInterface
        public String fcmToken() {
            return ShieldMessagingService.cachedToken(MainActivity.this);
        }

        /** Can this phone lock the app with a fingerprint, face or screen lock? */
        @JavascriptInterface
        public boolean canLock() {
            int auth = Build.VERSION.SDK_INT >= 30
                    ? BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL
                    : BiometricManager.Authenticators.BIOMETRIC_WEAK;
            return BiometricManager.from(MainActivity.this).canAuthenticate(auth) == BiometricManager.BIOMETRIC_SUCCESS;
        }

        /** Ask for the fingerprint (or screen lock). The result comes back through window.onShieldUnlock(true|false). */
        @JavascriptInterface
        public void unlock() {
            runOnUiThread(() -> {
                try {
                    BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                            .setTitle("Zana Shield")
                            .setSubtitle("Confirm it is you");
                    if (Build.VERSION.SDK_INT >= 30) {
                        info.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
                    } else {
                        info.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK).setNegativeButtonText("Cancel");
                    }
                    BiometricPrompt prompt = new BiometricPrompt(MainActivity.this, ContextCompat.getMainExecutor(MainActivity.this),
                            new BiometricPrompt.AuthenticationCallback() {
                                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) { report(true); }
                                @Override public void onAuthenticationError(int code, CharSequence msg) { report(false); }
                            });
                    prompt.authenticate(info.build());
                } catch (Exception e) {
                    report(false);
                }
            });
        }

        private void report(boolean ok) {
            getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript("window.onShieldUnlock&&window.onShieldUnlock(" + ok + ")", null));
        }
    }
}
