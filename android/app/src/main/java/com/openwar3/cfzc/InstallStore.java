package com.openwar3.cfzc;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.channels.ClosedChannelException;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Upstream's SAF install (electron/install.mjs, docs/android.md), plus the original KXXY
 *  managed MPQ backend. The WebView and browser both read THIS manifest and stream implementation.
 *  A null SAF tree means use the existing KXXY files, not "delete them" or "pick again". */
final class InstallStore {
    static final String PREFIX = "/_ow3install";
    private static final String KEY_TREE = "installTree";
    private static final String KEY_MODE = "installMode";
    private static final String MODE_SAF = "saf";
    private static final String MODE_MANAGED = "managed";
    // Must agree with electron/install.mjs REQUIRED_VERSION / NORMALIZED_STORES. Archives win.
    private static final List<String> PLAYABLE_STORES = Arrays.asList("1.30.4", "1.30.1", "1.31.1");
    private static final Pattern MPQ = Pattern.compile("(?i).*\\.mpq$");
    private static final Pattern MAP = Pattern.compile("(?i).*\\.(w3m|w3x)$");
    private static final Pattern CAMPAIGN = Pattern.compile("(?i).*\\.w3n$");
    private static final Pattern IDX = Pattern.compile("(?i)^[0-9a-f]{10}\\.idx$");
    private static final Pattern DATA_FILE = Pattern.compile("(?i)^data\\.(\\d{3})$");
    private static final Pattern CONFIG_HASH = Pattern.compile("(?i)^[0-9a-f]{32}$");
    private static final Pattern RANGE = Pattern.compile("^bytes=(\\d{1,18})-(\\d{0,18})$");
    private static final Pattern UNSIGNED = Pattern.compile("^[0-9]{1,18}$");
    private static InstallStore instance;
    static synchronized InstallStore get(Context c) {
        if (instance == null) instance = new InstallStore(c.getApplicationContext());
        return instance;
    }

    private final Context context;
    private final ContentResolver resolver;
    private final SharedPreferences prefs;
    private Uri savedTree;
    private boolean safMode;
    private File managed;
    private record Node(Uri tree, String docId, String name, String rel, boolean dir, long size, long mtime) {}
    private String lastImportPath;
    private String lastImportToken;
    private boolean strictListing;
    private final Map<String, Node> index = new HashMap<>();
    private final LinkedHashMap<Node, Open> open = new LinkedHashMap<>(16, 0.75f, true);
    private static final class Open {
        final ParcelFileDescriptor pfd;
        final ParcelFileDescriptor.AutoCloseInputStream stream;
        final FileChannel channel;
        Open(ParcelFileDescriptor pfd) {
            this.pfd = pfd; stream = new ParcelFileDescriptor.AutoCloseInputStream(pfd); channel = stream.getChannel();
        }
        void close() { try { stream.close(); } catch (IOException ignored) {} }
    }
    private InstallStore(Context c) {
        context = c; resolver = c.getContentResolver(); prefs = c.getSharedPreferences("openwar3", Context.MODE_PRIVATE);
        String saved = prefs.getString(KEY_TREE, null);
        savedTree = saved == null ? null : Uri.parse(saved);
        String mode = prefs.getString(KEY_MODE, null);
        safMode = mode == null ? savedTree != null : MODE_SAF.equals(mode);
        managed = ManagedInstall.current(c);
    }
    static boolean isRoute(String p) { return p != null && (p.startsWith(PREFIX + "/") || p.startsWith("/install/")); }
    static boolean mapName(String name) { return name != null && (MAP.matcher(name).matches() || CAMPAIGN.matcher(name).matches()); }
    static Intent picker() {
        return new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
    }
    synchronized Uri tree() { return safMode ? savedTree : null; }
    synchronized File managed() { return managed; }
    synchronized String description() { return tree() == null ? managed.getName() : describe(tree()); }
    synchronized String safDescription() { return savedTree == null ? "" : describe(savedTree); }
    synchronized boolean hasManaged() { return ManagedInstall.valid(managed); }
    synchronized boolean hasSafTree() { return savedTree != null && granted(savedTree) && looksLikeInstall(savedTree); }
    synchronized boolean ready() { return tree() == null ? hasManaged() : granted(tree()) && looksLikeInstall(tree()); }
    synchronized void keepTree(Uri uri, int flags) {
        resolver.takePersistableUriPermission(uri, flags & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION));
        Uri previous = savedTree;
        savedTree = uri;
        safMode = true;
        lastImportPath = null;
        lastImportToken = null;
        prefs.edit().putString(KEY_TREE, uri.toString()).putString(KEY_MODE, MODE_SAF).apply();
        clearIndex();
        if (previous != null && !previous.equals(uri)) releasePermission(previous);
    }
    synchronized void selectManaged(File dir) throws IOException {
        ManagedInstall.remember(context, dir);
        managed = dir;
        safMode = false;
        lastImportPath = null;
        lastImportToken = null;
        prefs.edit().putString(KEY_MODE, MODE_MANAGED).apply();
        clearIndex();
    }
    synchronized boolean useSaf() {
        if (!hasSafTree()) return false;
        safMode = true;
        lastImportPath = null;
        lastImportToken = null;
        prefs.edit().putString(KEY_MODE, MODE_SAF).apply();
        clearIndex();
        return true;
    }
    synchronized boolean useManaged() {
        if (!hasManaged()) return false;
        safMode = false;
        lastImportPath = null;
        lastImportToken = null;
        prefs.edit().putString(KEY_MODE, MODE_MANAGED).apply();
        clearIndex();
        return true;
    }
    private void releasePermission(Uri uri) {
        for (UriPermission p : resolver.getPersistedUriPermissions()) {
            if (uri.equals(p.getUri())) try {
                resolver.releasePersistableUriPermission(uri, (p.isReadPermission() ? Intent.FLAG_GRANT_READ_URI_PERMISSION : 0) |
                    (p.isWritePermission() ? Intent.FLAG_GRANT_WRITE_URI_PERMISSION : 0));
            } catch (SecurityException ignored) {}
        }
    }
    private void clearIndex() { index.clear(); for (Open o : open.values()) o.close(); open.clear(); }
    synchronized void rescan() { managed = ManagedInstall.current(context); clearIndex(); }
    synchronized boolean granted() { return granted(tree()); }
    private boolean granted(Uri target) {
        if (target == null) return false;
        for (UriPermission p : resolver.getPersistedUriPermissions()) if (p.getUri().equals(target) && p.isReadPermission()) return true;
        return false;
    }
    private static String describe(Uri uri) {
        String id = DocumentsContract.getTreeDocumentId(uri);
        int colon = id.indexOf(':');
        if (colon < 0) return id;
        String volume = id.substring(0, colon), rest = id.substring(colon + 1);
        return ("primary".equalsIgnoreCase(volume) ? "Internal storage" : volume) + (rest.isEmpty() ? "" : "/" + rest);
    }

    // --- walking the tree (paths speak WC3's backslash and are case-insensitive) -----------
    private static String join(String parent, String name) { return parent.isEmpty() ? name : parent + "\\" + name; }
    private static String key(String rel) { return rel.replace('/', '\\').toLowerCase(Locale.ROOT); }
    private static boolean safePart(String s) {
        return s != null && !s.isEmpty() && !s.equals(".") && !s.equals("..") && !s.contains("/") && !s.contains("\\") && s.indexOf('\0') < 0;
    }
    private List<Node> children(Uri t, String docId, String rel) {
        List<Node> out = new ArrayList<>();
        Uri uri = DocumentsContract.buildChildDocumentsUriUsingTree(t, docId);
        String[] cols = {DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED};
        try (Cursor c = resolver.query(uri, cols, null, null, null)) {
            if (c == null) { if (strictListing) throw new IllegalStateException("无法读取地图目录：" + rel); return out; }
            while (c.moveToNext()) {
                String name = c.getString(1);
                if (!safePart(name)) continue;
                Node n = new Node(t, c.getString(0), name, join(rel, name), DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2)), c.isNull(3) ? -1 : c.getLong(3), c.isNull(4) ? 0 : c.getLong(4));
                out.add(n);
                if (t.equals(tree())) index.put(key(n.rel), n);
            }
        } catch (RuntimeException e) { if (strictListing) throw e; /* Probe only: unreadable folder is absent. */ }
        return out;
    }
    private static Node find(List<Node> nodes, String name) { for (Node n : nodes) if (n.name.equalsIgnoreCase(name)) return n; return null; }
    private List<Node> top(Uri t) { return children(t, DocumentsContract.getTreeDocumentId(t), ""); }
    private static boolean regular(Node n) { return n != null && !n.dir; }
    private static boolean readablePath(String rel) {
        if (rel == null) return false;
        String[] parts = key(rel).split("\\\\", -1);
        for (String p : parts) if (!safePart(p)) return false;
        String last = parts[parts.length - 1];
        if (parts.length == 1) return MPQ.matcher(last).matches() || last.equals(".build.info") || last.equals("customkeys.txt");
        if (parts[0].equals("maps") || parts[0].equals("campaigns")) return mapName(last);
        return parts[0].equals("data") && (CONFIG_HASH.matcher(last).matches() || IDX.matcher(last).matches() || DATA_FILE.matcher(last).matches());
    }
    private synchronized Node resolve(String rel) throws IOException {
        if (!readablePath(rel)) return null;
        Node hit = index.get(key(rel));
        if (hit != null) return hit;
        Uri activeTree = tree();
        if (activeTree == null) {
            File f = ManagedInstall.resolve(managed, rel);
            if (!f.isFile()) return null;
            Node n = new Node(null, f.getAbsolutePath(), f.getName(), rel, false, f.length(), f.lastModified());
            index.put(key(rel), n); return n;
        }
        String docId = DocumentsContract.getTreeDocumentId(activeTree), at = "";
        Node node = null;
        for (String part : rel.split("[\\\\/]")) {
            node = index.get(key(join(at, part)));
            if (node == null) node = find(children(activeTree, docId, at), part);
            if (node == null) return null;
            at = node.rel; docId = node.docId;
        }
        return node;
    }
    private void collectMaps(Uri activeTree, Node dir, JSONArray maps, JSONObject mapMeta, int depth) throws JSONException {
        if (depth > 16) return;
        for (Node n : children(activeTree, dir.docId, dir.rel)) {
            if (n.dir) collectMaps(activeTree, n, maps, mapMeta, depth + 1);
            else if (MAP.matcher(n.name).matches()) addMap(n, maps, mapMeta);
        }
    }
    private static void addMap(Node n, JSONArray maps, JSONObject meta) throws JSONException {
        maps.put(n.rel);
        meta.put(n.rel, new JSONObject().put("size", n.size).put("mtime", n.mtime));
    }
    private void walkCasc(Uri activeTree, Node dir, int depth, JSONArray config, JSONArray idx, JSONObject data) throws JSONException {
        for (Node n : children(activeTree, dir.docId, dir.rel)) {
            if (n.dir) { if (depth < 3) walkCasc(activeTree, n, depth + 1, config, idx, data); }
            else if (IDX.matcher(n.name).matches()) idx.put(n.rel);
            else {
                Matcher m = DATA_FILE.matcher(n.name);
                if (m.matches()) data.put(String.valueOf(Integer.parseInt(m.group(1))), n.rel);
                else if (CONFIG_HASH.matcher(n.name).matches()) config.put(n.rel);
            }
        }
    }
    synchronized JSONObject manifest() throws JSONException, IOException { return manifest(false); }
    synchronized JSONObject manifest(boolean mapsOnly) throws JSONException, IOException {
        // Invalidate path/size lookups, not open archive streams a live browser may use.
        index.clear();
        strictListing = true;
        try {
            Uri activeTree = tree();
            JSONObject result = buildManifest(activeTree, mapsOnly);
            result.put("sourceId", activeTree == null ? "managed:" + managed.getAbsolutePath() : "saf:" + activeTree);
            result.put("lastImport", lastImportPath == null ? JSONObject.NULL : new JSONObject().put("path", lastImportPath).put("token", lastImportToken));
            return result;
        } finally { strictListing = false; }
    }
    private JSONObject buildManifest(Uri activeTree, boolean mapsOnly) throws JSONException, IOException {
        if (activeTree == null) return ManagedInstall.manifest(managed);
        List<Node> top = top(activeTree);
        JSONArray archives = new JSONArray(), maps = new JSONArray();
        JSONObject sizes = new JSONObject(), mapMeta = new JSONObject();
        for (Node n : top) if (!n.dir && MPQ.matcher(n.name).matches()) { archives.put(n.name); sizes.put(n.name, size(n)); }
        Node mapsDir = find(top, "Maps"), campaigns = find(top, "Campaigns");
        if (mapsDir != null && mapsDir.dir) collectMaps(activeTree, mapsDir, maps, mapMeta, 0);
        if (campaigns != null && campaigns.dir) for (Node n : children(activeTree, campaigns.docId, campaigns.rel)) {
            if (!n.dir && CAMPAIGN.matcher(n.name).matches()) addMap(n, maps, mapMeta);
        }
        Object casc = JSONObject.NULL;
        Node info = find(top, ".build.info"), dataDir = find(top, "Data"), keys = find(top, "CustomKeys.txt");
        if (!mapsOnly && regular(info) && dataDir != null && dataDir.dir && !mpqPair(top)) {
            JSONArray config = new JSONArray(), idx = new JSONArray(); JSONObject data = new JSONObject();
            walkCasc(activeTree, dataDir, 0, config, idx, data);
            casc = new JSONObject().put("buildInfo", info.rel).put("config", config).put("idx", idx).put("data", data);
        }
        return new JSONObject().put("archives", archives).put("sizes", sizes).put("maps", maps).put("mapMeta", mapMeta).put("casc", casc)
            .put("customKeys", regular(keys) ? keys.rel : JSONObject.NULL);
    }
    private static boolean mpqPair(List<Node> top) { return regular(find(top, "war3.mpq")) && regular(find(top, "war3x.mpq")); }
    synchronized boolean isMpqTree(Uri t) { return mpqPair(top(t)); }
    synchronized boolean hasRocArchive(Uri t) { return regular(find(top(t), "war3.mpq")); }
    synchronized boolean looksLikeInstall(Uri t) {
        List<Node> top = top(t);
        if (mpqPair(top)) return true;
        Node data = find(top, "Data");
        String v = data != null && data.dir ? version(t) : null;
        if (v == null) return false;
        String[] p = v.split("\\.");
        return p.length >= 3 && PLAYABLE_STORES.contains(p[0] + "." + p[1] + "." + p[2]);
    }
    synchronized String version(Uri t) {
        Node info = find(top(t), ".build.info");
        if (!regular(info)) return null;
        Uri uri = DocumentsContract.buildDocumentUriUsingTree(t, info.docId);
        try (InputStream in = resolver.openInputStream(uri)) {
            if (in == null) return null;
            byte[] buf = new byte[64 * 1024]; int len = 0, n;
            while (len < buf.length && (n = in.read(buf, len, buf.length - len)) > 0) len += n;
            String[] rows = new String(buf, 0, len, StandardCharsets.UTF_8).trim().split("\\r?\\n");
            String[] cols = rows[0].split("\\|", -1); int active = -1, ver = -1;
            for (int i = 0; i < cols.length; i++) {
                String col = cols[i].split("!", 2)[0].trim();
                if (col.equals("Active")) active = i; if (col.equals("Version")) ver = i;
            }
            if (ver < 0) return null;
            String first = null;
            for (int i = 1; i < rows.length; i++) {
                String[] cells = rows[i].split("\\|", -1);
                if (ver >= cells.length || cells[ver].isEmpty()) continue;
                if (active >= 0 && active < cells.length && cells[active].equals("1")) return cells[ver];
                if (first == null) first = cells[ver];
            }
            return first;
        } catch (IOException | RuntimeException ignored) { return null; }
    }

    // --- the only writes: hotkeys, Maps/Download and player-supplied Campaigns ------------
    private Node folder(Uri activeTree, Node parent, String name) throws IOException {
        String id = parent == null ? DocumentsContract.getTreeDocumentId(activeTree) : parent.docId;
        String rel = parent == null ? "" : parent.rel;
        Node found = find(children(activeTree, id, rel), name);
        if (found != null && found.dir) return found;
        Uri made = DocumentsContract.createDocument(resolver, DocumentsContract.buildDocumentUriUsingTree(activeTree, id), DocumentsContract.Document.MIME_TYPE_DIR, name);
        if (made == null) throw new IOException("Could not create " + name);
        return new Node(activeTree, DocumentsContract.getDocumentId(made), name, join(rel, name), true, 0, 0);
    }
    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[128 * 1024]; int n;
        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
    }
    private synchronized String write(String dir, String name, InputStream in, boolean overwrite, boolean exactName) throws IOException {
        if (!safePart(name) || name.startsWith(".") || name.matches(".*[\\\\/:*?\"<>|\\x00-\\x1f].*")) throw new IOException("无效文件名");
        Uri activeTree = tree();
        List<Node> here = Collections.emptyList(); Node parent = null; String parentId = null;
        if (activeTree != null) {
            if (!dir.isEmpty()) for (String part : dir.split("\\\\")) parent = folder(activeTree, parent, part);
            parentId = parent == null ? DocumentsContract.getTreeDocumentId(activeTree) : parent.docId;
            here = children(activeTree, parentId, dir);
        } else if (!ManagedInstall.valid(managed)) throw new IOException("没有可读取的游戏资源");
        for (int i = 1; i <= 99; i++) {
            int dot = name.lastIndexOf('.');
            String written = i == 1 ? name : name.substring(0, dot) + " (" + i + ")" + name.substring(dot);
            String rel = join(dir, written);
            Node existing = activeTree == null ? null : find(here, written);
            File file = activeTree == null ? ManagedInstall.resolve(managed, rel) : null;
            if (!overwrite && (existing != null || (file != null && file.exists()))) {
                if (exactName) throw new IOException("已存在同名文件：" + written);
                continue;
            }
            if (file != null) {
                File dest = file.getParentFile();
                if (!dest.isDirectory() && !dest.mkdirs()) throw new IOException("无法创建目录 " + dest.getName());
                File temp = File.createTempFile(".import-", ".part", dest);
                try {
                    try (OutputStream out = Files.newOutputStream(temp.toPath())) { copy(in, out); }
                    if (overwrite) Files.move(temp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING);
                    else Files.move(temp.toPath(), file.toPath());
                } finally { temp.delete(); }
            } else {
                Uri target = existing != null ? DocumentsContract.buildDocumentUriUsingTree(activeTree, existing.docId) :
                    DocumentsContract.createDocument(resolver, DocumentsContract.buildDocumentUriUsingTree(activeTree, parentId), "application/octet-stream", written);
                if (target == null) throw new IOException("无法创建 " + written);
                try (OutputStream out = resolver.openOutputStream(target, "wt")) {
                    if (out == null) throw new IOException("无法写入 " + written);
                    copy(in, out);
                } catch (IOException | RuntimeException e) {
                    if (existing == null) DocumentsContract.deleteDocument(resolver, target);
                    throw e;
                }
            }
            clearIndex(); return written;
        }
        throw new IOException("Too many maps of that name in Maps\\Download.");
    }
    String writeCustomKeys(byte[] bytes) throws IOException { return write("", "CustomKeys.txt", new ByteArrayInputStream(bytes), true, true); }
    String writeDownloadedMap(String name, byte[] bytes, boolean overwrite) throws IOException {
        if (name == null || !MAP.matcher(name).matches()) throw new IOException("Not a map file name.");
        return write("Maps\\Download", name, new ByteArrayInputStream(bytes), overwrite, false);
    }
    synchronized void importMap(Uri uri, String name) throws IOException {
        if (!mapName(name)) throw new IOException("请选择 .w3x、.w3m 地图或 .w3n 战役");
        try (InputStream in = resolver.openInputStream(uri)) {
            if (in == null) throw new IOException("无法读取 " + name);
            String dir = CAMPAIGN.matcher(name).matches() ? "Campaigns" : "Maps\\Download";
            String written = write(dir, name, in, false, true);
            lastImportPath = join(dir, written);
            lastImportToken = UUID.randomUUID().toString();
        }
    }

    // --- map file ops (assets/mapFiles.ts: the map list's right-click menu) ----------------

    private synchronized Node mapNode(String rel) {
        if (rel == null || !rel.matches("(?i)^maps[\\\\/].*") || !MAP.matcher(rel).matches()) return null;
        index.remove(key(rel)); // ask the folder, not the index: the file may have gone meanwhile
        try {
            Node n = resolve(rel);
            return n == null || n.dir ? null : n;
        } catch (IOException e) { return null; }
    }

    /** Walk to a folder node, including directories `resolve` refuses as files. */
    private synchronized Node resolveFolder(String rel) throws IOException {
        Uri activeTree = tree();
        if (activeTree == null) return null;
        String[] parts = rel.replace('/', '\\').split("\\\\");
        String docId = DocumentsContract.getTreeDocumentId(activeTree), at = "";
        Node node = null;
        for (String part : parts) {
            if (part.isEmpty()) continue;
            if (!safePart(part)) return null;
            node = index.get(key(join(at, part)));
            if (node == null) node = find(children(activeTree, docId, at), part);
            if (node == null || !node.dir) return null;
            at = node.rel; docId = node.docId;
        }
        return node;
    }

    /** The folder a map is in, as a document Android's Files app can open, or null. */
    synchronized Uri mapFolder(String rel) {
        Node map = mapNode(rel);
        Uri activeTree = tree();
        if (map == null || activeTree == null) return null;
        String path = map.rel;
        int cut = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
        try {
            Node dir = resolveFolder(cut <= 0 ? "" : path.substring(0, cut));
            // The plain document, not the one inside our tree: the Files app opens it by its own right.
            return dir == null ? null : DocumentsContract.buildDocumentUri(activeTree.getAuthority(), dir.docId);
        } catch (IOException e) { return null; }
    }

    /** Delete a map. One already gone is simply gone. There is no trash behind a SAF folder. */
    synchronized void deleteMap(String rel) throws IOException {
        Node map = mapNode(rel);
        if (map == null) return;
        Open held = open.remove(map);
        if (held != null) held.close();
        if (map.tree == null) {
            File file = new File(map.docId);
            if (file.exists() && !file.delete()) throw new IOException("Android could not delete " + map.name + ".");
        } else if (!DocumentsContract.deleteDocument(resolver, DocumentsContract.buildDocumentUriUsingTree(map.tree, map.docId))) {
            throw new IOException("Android could not delete " + map.name + ".");
        }
        index.remove(key(map.rel));
    }

    /**
     * `length` bytes of the install file at `rel` from `start`, read at once — the page's
     * SYNCHRONOUS reads of an on-demand archive (InstallSyncReader, assets/syncRange.ts). Null when
     * the file is not there or will not read.
     */
    byte[] readRange(String rel, long start, int length) {
        try {
            Node n = resolve(rel);
            if (n == null || n.dir || start < 0 || length < 0) return null;
            long total = size(n);
            if (start > total || length > total - start) return null;
            byte[] out = new byte[length];
            ByteBuffer buf = ByteBuffer.wrap(out);
            long pos = start;
            while (buf.hasRemaining()) {
                int r;
                try {
                    r = opened(n).channel.read(buf, pos);
                } catch (ClosedChannelException e) {
                    r = opened(n).channel.read(buf, pos); // evicted between the lookup and the read
                }
                if (r <= 0) return null; // past the end: the page asked for bytes that are not there
                pos += r;
            }
            return out;
        } catch (IOException e) {
            return null;
        }
    }

    // --- stream reads (upstream InstallStore.RangeStream) ---------------------------------
    private ParcelFileDescriptor descriptor(Node n) throws IOException {
        if (n.tree == null) return ParcelFileDescriptor.open(new File(n.docId), ParcelFileDescriptor.MODE_READ_ONLY);
        ParcelFileDescriptor pfd = resolver.openFileDescriptor(DocumentsContract.buildDocumentUriUsingTree(n.tree, n.docId), "r");
        if (pfd == null) throw new IOException("Could not open " + n.rel);
        return pfd;
    }
    private synchronized Open opened(Node n) throws IOException {
        Open o = open.get(n);
        if (o != null) return o;
        o = new Open(descriptor(n)); open.put(n, o);
        while (open.size() > 8) { Iterator<Open> it = open.values().iterator(); Open old = it.next(); it.remove(); old.close(); }
        return o;
    }
    private long size(Node n) throws IOException {
        long size = n.size >= 0 ? n.size : opened(n).pfd.getStatSize();
        if (size < 0) throw new IOException("无法获取资源大小：" + n.rel);
        return size;
    }
    /** A CASC slice can be 117 MB (docs/android.md). Never materialise it or a managed MPQ in
     *  the Java heap. Position reads share a descriptor; another reader may evict it meanwhile. */
    private final class RangeStream extends InputStream {
        final Node n; long pos; final long end;
        RangeStream(Node n, long start, long end) { this.n = n; pos = start; this.end = end; }
        @Override public int read(byte[] b, int off, int len) throws IOException {
            if (len == 0) return 0;
            if (pos >= end) return -1;
            ByteBuffer buf = ByteBuffer.wrap(b, off, (int)Math.min(Math.min(len, 1 << 20), end - pos));
            int r;
            try { r = opened(n).channel.read(buf, pos); } catch (ClosedChannelException e) { r = opened(n).channel.read(buf, pos); }
            if (r <= 0) return -1;
            pos += r; return r;
        }
        @Override public int read() throws IOException { byte[] b = new byte[1]; return read(b, 0, 1) < 0 ? -1 : b[0] & 255; }
        @Override public int available() { return (int)Math.min(Integer.MAX_VALUE, end - pos); }
    }
    private static Map<String,String> headers() {
        Map<String,String> h = new HashMap<>(); h.put("Cache-Control", "no-store"); h.put("X-Content-Type-Options", "nosniff");
        h.put("Content-Security-Policy", "sandbox; frame-ancestors 'none'"); return h;
    }
    static WebResourceResponse text(int status, String reason, String body) {
        return new WebResourceResponse("text/plain", "utf-8", status, reason, headers(), new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)));
    }
    private static WebResourceResponse bytes(int status, String reason, Map<String,String> h, InputStream in) {
        return new WebResourceResponse("application/octet-stream", null, status, reason, h, in);
    }
    WebResourceResponse serve(Uri url, String method, String rangeHeader) {
        try {
            if (!"GET".equals(method) && !"HEAD".equals(method)) return text(405, "Method Not Allowed", "Read only");
            String path = url.getPath();
            if (!isRoute(path)) return text(404, "Not Found", "Unknown route");
            String route = path.substring(path.indexOf('/', 1));
            if (route.equals("/manifest.json")) {
                byte[] data = manifest("1".equals(url.getQueryParameter("mapsOnly"))).toString().getBytes(StandardCharsets.UTF_8);
                return new WebResourceResponse("application/json", "utf-8", 200, "OK", headers(), new ByteArrayInputStream(data));
            }
            if (!route.equals("/file")) return text(404, "Not Found", "Unknown route");
            String rel = url.getQueryParameter("path");
            String expectedSize = url.getQueryParameter("mapSize"), expectedMtime = url.getQueryParameter("mapMtime");
            Node n;
            synchronized (this) {
                if (rel != null && expectedMtime != null) index.remove(key(rel));
                n = resolve(rel);
            }
            if (!regular(n)) return text(404, "Not Found", "Not found");
            if (expectedSize != null || expectedMtime != null) {
                if (expectedSize == null || expectedMtime == null || !UNSIGNED.matcher(expectedSize).matches() || !UNSIGNED.matcher(expectedMtime).matches()) return text(400, "Bad Request", "Invalid map version");
                if (n.size != Long.parseLong(expectedSize) || n.mtime != Long.parseLong(expectedMtime)) return text(409, "Conflict", "Map changed; refresh the map list");
            }
            long size = size(n);
            Map<String,String> h = headers(); h.put("Accept-Ranges", "bytes"); h.put("X-OW3-Size", String.valueOf(size)); h.put("X-OW3-Ranges", "query");
            String offset = url.getQueryParameter("offset"), length = url.getQueryParameter("length"), q = url.getQueryParameter("range");
            String range = q != null ? "bytes=" + q : rangeHeader;
            long start = 0, end = size; int status = 200;
            if (offset != null || length != null) {
                // KXXY's synchronous MPQ reader expects a distinct 200 resource, not a 206.
                if (range != null || offset == null || length == null || !UNSIGNED.matcher(offset).matches() || !UNSIGNED.matcher(length).matches()) return text(416, "Range Not Satisfiable", "Invalid slice");
                start = Long.parseLong(offset); long count = Long.parseLong(length);
                if (start > size || count > size - start) return text(416, "Range Not Satisfiable", "Invalid slice");
                end = start + count;
            } else if (range != null) {
                Matcher m = RANGE.matcher(range);
                if (!m.matches()) return text(416, "Range Not Satisfiable", "Invalid range");
                start = Long.parseLong(m.group(1)); end = m.group(2).isEmpty() ? size : Math.min(size, Long.parseLong(m.group(2)) + 1);
                if (start >= end) { h.put("Content-Range", "bytes */" + size); return bytes(416, "Range Not Satisfiable", h, new ByteArrayInputStream(new byte[0])); }
                h.put("Content-Range", "bytes " + start + "-" + (end-1) + "/" + size); status = 206;
            }
            // The K60 WebView derives a length from available() and may append a conflicting
            // Content-Length. X-OW3-Size on HEAD and RangeStream.available() suffice for both readers.
            InputStream in;
            if ("HEAD".equals(method) || end == start) in = new ByteArrayInputStream(new byte[0]);
            else if (offset != null || range != null) { opened(n); in = new RangeStream(n, start, end); }
            else in = new ParcelFileDescriptor.AutoCloseInputStream(descriptor(n));
            return bytes(status, status == 206 ? "Partial Content" : "OK", h, in);
        } catch (Exception e) { return text(500, "Internal Server Error", e.getMessage() == null ? "Resource unavailable" : e.getMessage()); }
    }
}
