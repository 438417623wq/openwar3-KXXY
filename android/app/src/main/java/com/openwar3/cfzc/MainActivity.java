package com.openwar3.cfzc;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import android.provider.DocumentsContract;
import android.util.Log;
import android.view.*;
import android.webkit.*;
import com.etheller.warsmash.android.KxxyControls;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** KXXY's resource manager, not the game WebView. Its native launcher API is confined to the
 *  three packaged launcher assets. GameActivity owns Capacitor, its plugins and the live overlay. */
public final class MainActivity extends Activity {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final Set<String> ARCHIVES = new HashSet<>(Arrays.asList("deprecated.mpq", "war3.mpq", "war3local.mpq", "war3x.mpq", "war3xlocal.mpq", "war3patch.mpq"));
    private static final Set<String> PROJECTS = new HashSet<>(Arrays.asList("https://github.com/438417623wq/openwar3-KXXY",
        "https://github.com/elevchyt/openwar3", "https://github.com/438417623wq/W3AndroidEngine-KXXY-CN",
        "https://github.com/nikoltu/W3AndroidEngine", "https://github.com/Veigar890/Warsmash-Mobile-MOBA"));
    private WebView web;
    private InstallStore store;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private volatile boolean busy, ready, scanning;
    private volatile String progress = "", error = "", stateJson = "{}", pendingPickMode = "saf";

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        store = InstallStore.get(this);
        web = new WebView(this);
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.addJavascriptInterface(new Host(), "AndroidHost");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                if (local(url) && "GET".equals(request.getMethod()) && ("/launcher/index.html".equals(path) ||
                        "/launcher/launcher.js".equals(path) || "/launcher/launcher.css".equals(path))) {
                    try { return asset(MainActivity.this, path.substring(1)); } catch (IOException ignored) {}
                }
                return InstallStore.text(403, "Forbidden", "Not a launcher asset");
            }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                ((ViewGroup)view.getParent()).removeView(view); view.destroy(); web = null;
                new AlertDialog.Builder(MainActivity.this).setMessage("安卓回收了页面，是否重新打开资源管理？")
                    .setPositiveButton("重新打开", (d,w) -> recreate()).setCancelable(false).show(); return true;
            }
        });
        immersive();
        web.loadUrl(ORIGIN + "/launcher/index.html");
    }
    static boolean local(Uri u) {
        return u != null && "https".equals(u.getScheme()) && "appassets.androidplatform.net".equals(u.getHost()) &&
            u.getUserInfo() == null && (u.getPort() == -1 || u.getPort() == 443);
    }
    private void immersive() { getWindow().getDecorView().setSystemUiVisibility(5894); }
    @Override public void onWindowFocusChanged(boolean focus) { super.onWindowFocusChanged(focus); if (focus) immersive(); }
    @Override protected void onPause() { super.onPause(); if (web != null) web.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); requestRefresh(); }
    private void requestRefresh() {
        if (busy || scanning) return;
        scanning = true;
        io.execute(this::refresh);
    }
    @Override protected void onDestroy() {
        if (web != null) { web.removeJavascriptInterface("AndroidHost"); ((ViewGroup) web.getParent()).removeView(web); web.destroy(); }
        io.shutdown(); super.onDestroy();
    }
    @Override public void onBackPressed() {
        if (busy) new AlertDialog.Builder(this).setMessage("正在导入资源，请等待完成。").setPositiveButton("确定", null).show();
        else super.onBackPressed();
    }

    private final class Host {
        @JavascriptInterface public void startGame() { runOnUiThread(() -> {
            if (!busy && !scanning && ready) startActivity(new Intent(MainActivity.this, GameActivity.class));
        }); }
        @JavascriptInterface public void openBrowser() { runOnUiThread(() -> {
            if (busy || scanning || !ready) return;
            error = "";
            Intent service = new Intent(MainActivity.this, BrowserGameService.class)
                .putExtra("controls", KxxyControls.browserSnapshot(MainActivity.this))
                .putExtra("result", new ResultReceiver(new Handler(Looper.getMainLooper())) {
                    @Override protected void onReceiveResult(int code, Bundle data) {
                        if (isFinishing() || isDestroyed()) return;
                        if (code != 0) { error = data.getString("error"); return; }
                        try { startActivity(Intent.createChooser(new Intent(Intent.ACTION_VIEW, Uri.parse(data.getString("url"))).addCategory(Intent.CATEGORY_BROWSABLE), "选择浏览器进行游戏")); }
                        catch (ActivityNotFoundException e) { error = "未找到浏览器，请先安装浏览器。"; stopService(new Intent(MainActivity.this, BrowserGameService.class)); }
                    }
                });
            try { startForegroundService(service); } catch (Exception e) { error = "无法启动浏览器服务：" + e.getMessage(); }
        }); }
        @JavascriptInterface public void stopBrowser() { runOnUiThread(() -> new AlertDialog.Builder(MainActivity.this)
            .setTitle("停止浏览器游戏服务？").setMessage("浏览器中的游戏将无法继续读取资源，请先结束或保存对局。")
            .setNegativeButton("继续运行", null).setPositiveButton("停止服务", (d,w) -> stopService(new Intent(MainActivity.this, BrowserGameService.class))).show()); }
        @JavascriptInterface public void openProjectLink(String url) {
            if (!PROJECTS.contains(url)) return;
            runOnUiThread(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)); }
                catch (ActivityNotFoundException e) { new AlertDialog.Builder(MainActivity.this).setMessage(url).setPositiveButton("关闭", null).show(); }
            });
        }
        @JavascriptInterface public String state() {
            try { return new JSONObject(stateJson).put("version", BuildConfig.VERSION_NAME).put("busy", busy).put("scanning", scanning)
                    .put("browserRunning", BrowserGameService.running).put("progress", progress).put("error", error).toString(); }
            catch (JSONException e) { return "{}"; }
        }
        @JavascriptInterface public void pickFolder() { pickFolderMode("saf"); }
        @JavascriptInterface public void pickFolderMode(String mode) { runOnUiThread(() -> {
            if (busy || BrowserGameService.running) return;
            pendingPickMode = "copy".equals(mode) ? "copy" : "saf";
            error = "";
            startActivityForResult(InstallStore.picker(), 11);
        }); }
        @JavascriptInterface public void useSaf() { runOnUiThread(() -> {
            if (busy || BrowserGameService.running) return;
            error = "";
            io.execute(() -> { if (store.useSaf()) refresh(); else { error = "已授权目录不可用，请重新选择目录挂载。"; refresh(); } });
        }); }
        @JavascriptInterface public void useManaged() { runOnUiThread(() -> {
            if (busy || BrowserGameService.running) return;
            error = "";
            io.execute(() -> { if (store.useManaged()) refresh(); else { error = "未找到可用的本地 MPQ 副本。"; refresh(); } });
        }); }
        @JavascriptInterface public void importMaps() { runOnUiThread(() -> {
            if (busy || BrowserGameService.running || !ready) return;
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), 12);
        }); }
        @JavascriptInterface public void refresh() { runOnUiThread(MainActivity.this::requestRefresh); }
    }
    private void refresh() {
        scanning = true;
        try {
            store.rescan();
            ready = store.ready();
            JSONObject s = ready ? store.manifest() : new JSONObject();
            stateJson = s.put("ready", ready).put("folder", ready ? store.description() : "").put("saf", store.tree() != null)
                .put("canUseSaf", store.hasSafTree()).put("safFolder", store.safDescription())
                .put("canUseManaged", store.hasManaged()).toString();
        } catch (Exception e) { ready = false; stateJson = "{}"; error = e.getMessage(); }
        finally { scanning = false; }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (result != RESULT_OK || data == null || busy || BrowserGameService.running) return;
        if (request == 11 && data.getData() != null) {
            final String mode = pendingPickMode;
            busy = true; error = ""; progress = "正在检查目录…";
            io.execute(() -> {
                try {
                    Uri tree = data.getData();
                    if ("copy".equals(mode)) {
                        if (store.isMpqTree(tree)) importTree(tree);
                        else if (store.looksLikeInstall(tree)) throw new IOException("该目录为 CASC 数据版本，体积较大不支持复制导入，请切换到「直接挂载」模式选择。");
                        else throw new IOException("请选择包含 War3.mpq 和 War3x.mpq 的经典版 Warcraft III 根目录。");
                    } else {
                        if (store.looksLikeInstall(tree)) store.keepTree(tree, data.getFlags());
                        else throw new IOException("请选择经典版 Warcraft III 根目录（含 War3.mpq 和 War3x.mpq，或支持的 1.30.1、1.30.4、1.31.1 数据目录）。");
                    }
                    refresh();
                } catch (Exception e) { error = e.getMessage(); } finally { busy = false; }
            });
        } else if (request == 12) {
            List<Uri> uris = new ArrayList<>();
            if (data.getClipData() != null) for (int i=0; i<data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
            else if (data.getData() != null) uris.add(data.getData());
            busy = true; error = "";
            io.execute(() -> {
                try {
                    for (Uri uri : uris) {
                        String name = documentName(uri); progress = "正在导入 " + name;
                        store.importMap(uri, name);
                    }
                } catch (Exception e) { error = e.getMessage(); } finally { refresh(); busy = false; }
            });
        }
    }
    private record Entry(Uri uri, String path, long size) {}
    private void collect(Uri tree, String id, String prefix, List<Entry> list, int depth) throws IOException {
        if (depth > 16) throw new IOException("资源目录过深");
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id);
        String[] cols = {DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE};
        try (Cursor c = getContentResolver().query(children, cols, null, null, null)) {
            if (c == null) throw new IOException("无法读取所选目录");
            while (c.moveToNext()) {
                String name = c.getString(1);
                if (name == null || name.isEmpty() || name.contains("/") || name.contains("\\") || name.equals(".") || name.equals("..")) continue;
                String lower = name.toLowerCase(Locale.ROOT), path = prefix + name;
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2))) {
                    if (depth > 0 || lower.equals("maps") || lower.equals("campaigns")) collect(tree, c.getString(0), path + "/", list, depth + 1);
                } else if ((depth == 0 && (ARCHIVES.contains(lower) || lower.equals("customkeys.txt"))) || InstallStore.mapName(name)) {
                    if (list.size() >= 20000) throw new IOException("资源目录文件过多");
                    list.add(new Entry(DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0)), path, c.getLong(3)));
                }
            }
        }
    }
    private void importTree(Uri tree) throws IOException {
        File staging = new File(getFilesDir(), "install-" + System.currentTimeMillis());
        if (!staging.mkdir()) throw new IOException("无法创建导入目录");
        boolean selected = false;
        try {
            List<Entry> files = new ArrayList<>(); collect(tree, DocumentsContract.getTreeDocumentId(tree), "", files, 0);
            long total = 0;
            for (Entry e : files) total += Math.max(0, e.size);
            if (total + 256L*1024*1024 > staging.getUsableSpace()) throw new IOException("可用空间不足，请先释放存储空间");
            int i = 0;
            for (Entry e : files) {
                String label = (++i) + "/" + files.size() + " · " + e.path;
                File file = ManagedInstall.resolve(staging, e.path);
                file.getParentFile().mkdirs(); progress = "正在导入 " + label;
                try (InputStream in = getContentResolver().openInputStream(e.uri); OutputStream out = new FileOutputStream(file)) {
                    if (in == null) throw new IOException("无法读取 " + label);
                    byte[] buf = new byte[256*1024]; int n; long size=0, last=0;
                    while ((n=in.read(buf)) != -1) { out.write(buf,0,n); size+=n; if(size-last >= 4*1024*1024) { progress="正在导入 " + label + " · " + size/1048576 + " MB"; last=size; } }
                    if (e.size > 0 && size != e.size) throw new IOException("资源未复制完整：" + e.path);
                }
            }
            File previous = store.managed();
            store.selectManaged(staging); selected = true;
            // Original replacement semantics: only retire the previous private import AFTER a
            // successful explicit MPQ replacement. Never delete the SAF source or the ADB copy.
            if (previous.getParentFile().equals(getFilesDir()) && previous.getName().matches("install-\\d+") && !previous.equals(staging)) deleteTree(previous);
        } finally { if (!selected) deleteTree(staging); }
    }
    private static void deleteTree(File f) { File[] children = f.listFiles(); if (children != null) for (File c : children) deleteTree(c); f.delete(); }
    private String documentName(Uri uri) throws IOException {
        try (Cursor c = getContentResolver().query(uri, new String[]{"_display_name"}, null, null, null)) {
            if (c == null || !c.moveToFirst()) throw new IOException("无法读取文件名");
            return c.getString(0);
        }
    }

    /** Reads only a packaged asset. The browser supplies a path under public/; the launcher
     *  explicitly allows its three assets. No install file is ever served as a page or script. */
    static WebResourceResponse asset(Context c, String asset) throws IOException {
        String p = asset.toLowerCase(Locale.ROOT);
        if (asset.contains("..") || asset.contains("\\") || asset.startsWith("/")) throw new IOException("Invalid asset path");
        String mime = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(p.substring(p.lastIndexOf('.') + 1));
        if (p.endsWith(".js") || p.endsWith(".mjs")) mime="text/javascript";
        else if (p.endsWith(".wasm")) mime="application/wasm";
        else if (p.endsWith(".woff2")) mime="font/woff2";
        else if (p.endsWith(".avif")) mime="image/avif";
        Map<String,String> headers = new HashMap<>(); headers.put("X-Content-Type-Options", "nosniff");
        if (asset.startsWith("launcher/")) headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-src 'none'; base-uri 'none'");
        return new WebResourceResponse(mime == null ? "application/octet-stream" : mime, null, 200, "OK", headers, c.getAssets().open(asset));
    }
}
