package studio.agent.mobile;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.function.Consumer;

public class MainActivity extends BridgeActivity {
    ActivityResultLauncher<String[]> open;
    ActivityResultLauncher<String> save, ask;
    Consumer<Uri> chosen;

    @Override
    protected void onCreate(Bundle state) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(StudioPlugin.class);
        Engine.get(this).activity = this;
        super.onCreate(state);
        EdgeToEdge.enable(this);
        // Uniquement sur un appareil d'essai (émulateur) : jamais sur un téléphone du commerce.
        if (!"user".equals(Build.TYPE)) WebView.setWebContentsDebuggingEnabled(true);
        open = registerForActivityResult(new ActivityResultContracts.OpenDocument(), this::pick);
        save = registerForActivityResult(new ActivityResultContracts.CreateDocument("application/octet-stream"), this::pick);
        ask = registerForActivityResult(new ActivityResultContracts.RequestPermission(), ok -> {});
        // Android peut fermer la page pour libérer de la mémoire : le noyau, lui, continue. On réaffiche simplement la page.
        bridge.addWebViewListener(new WebViewListener() { @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { runOnUiThread(() -> recreate()); return true; } });
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { bridge.getWebView().evaluateJavascript("!!(window.retour&&window.retour())", r -> { if (!"true".equals(r)) moveTaskToBack(true); }); }
        });
    }

    private void pick(Uri u) { Consumer<Uri> c = chosen; chosen = null; if (c != null) c.accept(u); }
    private void tapped(Intent i) { if (i != null && i.hasExtra("tap")) Engine.get(this).tell("tap", i.getIntExtra("tap", 0)); }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); tapped(i); }
    @Override public void onResume() { super.onResume(); Engine.get(this).tell("watching", true); }
    @Override public void onPause() { super.onPause(); Engine.get(this).tell("watching", false); }
    @Override public void onDestroy() { Engine e = Engine.get(this); if (e.activity == this) e.activity = null; pick(null); super.onDestroy(); }

    void askNotices() { if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) ask.launch(Manifest.permission.POST_NOTIFICATIONS); }
}
