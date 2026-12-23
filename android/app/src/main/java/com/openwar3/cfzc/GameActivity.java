package com.openwar3.cfzc;

import android.app.AlertDialog;
import android.content.Intent;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.etheller.warsmash.android.KxxyControls;
import com.etheller.warsmash.input.touch.RtsOverlayState;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.ServerPath;
import java.util.Collections;
import java.util.Set;
import org.json.JSONObject;

/** Capacitor owns the actual game WebView, file plugins, chrome client and lifecycle. The launcher
 *  and external browser are separate windows; neither receives this native game input bridge. */
public final class GameActivity extends BridgeActivity {
    private KxxyControls controls;

    @Override protected void onCreate(Bundle saved) {
        registerPlugin(OpenWar3Plugin.class);
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        immersive();
    }

    @Override protected void load() {
        // BridgeActivity has inflated this WebView, but Bridge.Builder.create() has not loaded it.
        // Bind at DOCUMENT START on our origin, before even the first game module tests AndroidHost.
        WebView web = findViewById(com.getcapacitor.android.R.id.webview);
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
                !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            new AlertDialog.Builder(this).setTitle("请更新 Android System WebView")
                .setMessage("应用内游戏需要支持安全消息通道的 WebView。也可以返回资源管理，使用浏览器打开游戏。")
                .setCancelable(false).setPositiveButton("返回资源管理", (d, w) -> finish()).show();
            return;
        }
        FrameLayout root = findViewById(android.R.id.content);
        controls = new KxxyControls(this, web, root);
        Set<String> origin = Collections.singleton(MainActivity.ORIGIN);
        WebViewCompat.addWebMessageListener(web, "kxxyInput", origin, (view, message, source, mainFrame, reply) -> {
            if (!mainFrame || !MainActivity.local(source) || isFinishing() || isDestroyed()) return;
            String command = message.getData();
            if ("show".equals(command)) controls.visible(true);
            else if ("hide".equals(command)) controls.visible(false);
            else if ("feedback".equals(command)) RtsOverlayState.get().feedback();
            else if ("launcher".equals(command)) finish();
            else if (command.startsWith("settings:")) controls.updateBrowserSettings(command.substring("settings:".length()));
        });
        // Synchronous initial state, then the overlay pushes changes through ow3NativeControls.
        // The all-frame @JavascriptInterface fallback is deliberately not used in the game.
        WebViewCompat.addDocumentStartJavaScript(web,
            "if (top === self && (location.pathname === '/' || location.pathname === '/index.html')) {" +
            "window.AndroidHost = Object.freeze({controlsState:()=>" + JSONObject.quote(controls.snapshot()) +
            ",controlsVisible:on=>kxxyInput.postMessage(on?'show':'hide')," +
            "controlsFeedback:()=>kxxyInput.postMessage('feedback')," +
            "controlsUpdated:s=>kxxyInput.postMessage('settings:'+JSON.stringify({viewZoom:s.viewZoom,rpgQuickCast:s.rpgQuickCast," +
            "rpgInventoryCollapsed:s.rpgInventoryCollapsed,rpgSkillsHidden:s.rpgSkillsHidden,rpgMultiboardHidden:s.rpgMultiboardHidden}))," +
            "returnToLauncher:()=>kxxyInput.postMessage('launcher')});}", origin);
        // The install's synchronous reads (InstallSyncReader). Added before the page has loaded
        // so the first document already sees window.ow3InstallSync.
        web.addJavascriptInterface(new InstallSyncReader(this), "ow3InstallSync");
        // Capacitor's explicit ServerPath posts its first loadUrl. This installs our client before
        // that navigation, instead of trying to reload a page whose initial fetches already ran.
        bridgeBuilder.setServerPath(new ServerPath(ServerPath.PathType.ASSET_PATH, "public"));
        super.load();
        PerfProfiler.install(this, web); // a profiling build only
        getBridge().setWebViewClient(new OW3WebViewClient(getBridge()));
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                new AlertDialog.Builder(GameActivity.this).setTitle("返回资源管理？").setMessage("当前未保存的对局将结束。")
                    .setNegativeButton("继续游戏", null).setPositiveButton("返回", (d, w) -> finish()).show();
            }
        });
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        return (controls != null && controls.dispatch(event)) || super.dispatchTouchEvent(event);
    }
    @Override public void onPause() {
        if (controls != null) controls.release();
        super.onPause();
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data); // Capacitor plugins and its file chooser
        if (controls != null) controls.activityResult(request, result == RESULT_OK ? data : null);
    }
    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) immersive();
    }
    private void immersive() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.hide(WindowInsetsCompat.Type.systemBars());
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
