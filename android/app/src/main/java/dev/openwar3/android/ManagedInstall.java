package dev.openwar3.android;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The original KXXY install (files/install[-timestamp], or the app-specific external WarcraftIII).
 *  Never move one at upgrade. The previous Activity#getPreferences file is a SHORT activity name
 *  in a release and the FULL class name under the .dev applicationId. */
final class ManagedInstall {
    private ManagedInstall() {}
    private static SharedPreferences prefs(Context c) {
        String cls = MainActivity.class.getName(), pkg = c.getPackageName() + ".";
        return c.getSharedPreferences(cls.startsWith(pkg) ? cls.substring(pkg.length()) : cls, Context.MODE_PRIVATE);
    }
    static File current(Context c) {
        String saved = prefs(c).getString("install", "install");
        File dir = new File(c.getFilesDir(), saved != null && saved.matches("install(?:-\\d+)?") ? saved : "install");
        File external = c.getExternalFilesDir(null);
        if (!valid(dir) && external != null) {
            File sideload = new File(external, "WarcraftIII");
            if (valid(sideload)) return sideload;
        }
        return dir;
    }
    static void remember(Context c, File dir) throws IOException {
        if (!dir.getParentFile().equals(c.getFilesDir()) || !dir.getName().matches("install-\\d+") || !valid(dir) ||
                !prefs(c).edit().putString("install", dir.getName()).commit()) throw new IOException("无法保存导入目录");
    }
    static boolean valid(File dir) {
        File[] files = dir.listFiles(File::isFile);
        boolean base = false, expansion = false;
        if (files != null) for (File f : files) {
            if (f.getName().equalsIgnoreCase("war3.mpq")) base = true;
            if (f.getName().equalsIgnoreCase("war3x.mpq")) expansion = true;
        }
        return base && expansion;
    }
    static JSONObject manifest(File dir) throws JSONException, IOException {
        JSONArray archives = new JSONArray(), maps = new JSONArray();
        JSONObject sizes = new JSONObject(), mapMeta = new JSONObject();
        String keys = null;
        File[] files = dir.listFiles();
        if (files == null) throw new IOException("无法读取资源目录");
        for (File f : files) {
            if (Files.isSymbolicLink(f.toPath())) continue;
            String name = f.getName();
            if (f.isDirectory() && (name.equalsIgnoreCase("Maps") || name.equalsIgnoreCase("Campaigns"))) listMaps(dir, f, maps, mapMeta, 0);
            else if (f.isFile() && name.toLowerCase(Locale.ROOT).endsWith(".mpq")) { archives.put(name); sizes.put(name, f.length()); }
            else if (f.isFile() && name.equalsIgnoreCase("CustomKeys.txt")) keys = name;
        }
        return new JSONObject().put("archives", archives).put("maps", maps).put("sizes", sizes).put("mapMeta", mapMeta)
            .put("casc", JSONObject.NULL).put("customKeys", keys == null ? JSONObject.NULL : keys);
    }
    private static void listMaps(File root, File dir, JSONArray maps, JSONObject mapMeta, int depth) throws JSONException, IOException {
        File[] files = dir.listFiles();
        if (depth > 16) return;
        if (files == null) throw new IOException("无法读取地图目录：" + dir.getName());
        Arrays.sort(files, Comparator.comparing(File::getName));
        for (File f : files) {
            if (Files.isSymbolicLink(f.toPath())) continue;
            if (f.isDirectory()) listMaps(root, f, maps, mapMeta, depth + 1);
            else if (f.isFile() && InstallStore.mapName(f.getName())) {
                String path = root.toPath().relativize(f.toPath()).toString().replace('/', '\\');
                maps.put(path);
                mapMeta.put(path, new JSONObject().put("size", f.length()).put("mtime", f.lastModified()));
            }
        }
    }
    /** No '..', symlink escapes, or case-sensitive duplicate Maps/Download directories. */
    static File resolve(File root, String path) throws IOException {
        File at = root.getCanonicalFile();
        for (String part : path.split("[\\\\/]", -1)) {
            if (part.isEmpty() || part.equals(".") || part.equals("..")) throw new IOException("Invalid install path");
            File next = new File(at, part);
            if (!next.exists()) {
                String[] names = at.list();
                if (names != null) for (String n : names) if (n.equalsIgnoreCase(part)) { next = new File(at, n); break; }
            }
            if (Files.isSymbolicLink(next.toPath())) throw new IOException("Invalid install path");
            at = next;
        }
        return at;
    }
}
