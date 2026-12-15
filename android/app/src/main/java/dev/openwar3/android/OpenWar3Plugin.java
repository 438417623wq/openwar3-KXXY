package dev.openwar3.android;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The install half of ow3native. App/Filesystem remain upstream Capacitor plugins. The fork
 *  deliberately has no upstream update plugin or permission to install packages. */
@CapacitorPlugin(name = "OpenWar3")
public class OpenWar3Plugin extends Plugin {
    private InstallStore store;
    @Override public void load() { store = InstallStore.get(getContext()); }

    @PluginMethod public void getInstall(PluginCall call) {
        getBridge().execute(() -> {
            JSObject o = new JSObject();
            Uri tree = store.tree();
            boolean present = tree == null ? store.managed().isDirectory() : store.granted();
            o.put("path", store.description());
            o.put("present", present);
            o.put("version", tree != null && present ? store.version(tree) : null);
            o.put("valid", present && store.ready());
            call.resolve(o);
        });
    }

    @PluginMethod public void pickInstall(PluginCall call) {
        if (BrowserGameService.running) { call.reject("请先停止浏览器游戏服务。"); return; }
        startActivityForResult(call, InstallStore.picker(), "picked");
    }

    @ActivityCallback private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            JSObject o = new JSObject(); o.put("cancelled", true); call.resolve(o); return;
        }
        Uri tree = data.getData();
        getBridge().execute(() -> {
            try {
                JSObject o = new JSObject();
                if (!store.looksLikeInstall(tree)) {
                    JSObject refused = new JSObject();
                    refused.put("version", store.version(tree));
                    refused.put("reignOfChaos", store.hasRocArchive(tree));
                    o.put("refused", refused);
                } else {
                    store.keepTree(tree, data.getFlags());
                    o.put("path", store.description());
                }
                call.resolve(o);
            } catch (Exception e) { call.reject(e.getMessage()); }
        });
    }

    @PluginMethod public void writeInstallFile(PluginCall call) {
        String kind = call.getString("kind", "");
        String name = call.getString("name", "");
        String data = call.getString("data", "");
        boolean overwrite = Boolean.TRUE.equals(call.getBoolean("overwrite", true));
        getBridge().execute(() -> {
            try {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                String written;
                if ("customKeys".equals(kind)) written = store.writeCustomKeys(bytes);
                else if ("map".equals(kind)) written = store.writeDownloadedMap(name, bytes, overwrite);
                else { call.reject("Unknown install write."); return; }
                JSObject o = new JSObject(); o.put("name", written); call.resolve(o);
            } catch (Exception e) { call.reject(e.getMessage()); }
        });
    }

    /** Delete a map — the map list's right-click menu (src/assets/mapFiles.ts). */
    @PluginMethod public void deleteMap(PluginCall call) {
        String path = call.getString("path", "");
        getBridge().execute(() -> {
            try { store.deleteMap(path); call.resolve(); }
            catch (Exception e) { call.reject(e.getMessage() != null ? e.getMessage() : e.toString()); }
        });
    }

    /** Open a map's folder in Android's Files app (SAF installs only). */
    @PluginMethod public void revealMap(PluginCall call) {
        String path = call.getString("path", "");
        getBridge().execute(() -> {
            if (store.tree() == null) { call.reject("应用私有目录中的地图无法在文件管理器中打开。"); return; }
            Uri folder = store.mapFolder(path);
            if (folder == null) { call.reject("The file is no longer there."); return; }
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(folder, DocumentsContract.Document.MIME_TYPE_DIR);
            view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try { getContext().startActivity(view); call.resolve(); }
            catch (ActivityNotFoundException | SecurityException e) { call.reject("This device has no Files app that can open the folder."); }
        });
    }
}
