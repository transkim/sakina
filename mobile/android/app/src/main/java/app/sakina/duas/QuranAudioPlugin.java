package app.sakina.duas;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;

/** Saves Quran recitation files on the phone, an SD card / USB drive or a picked folder so they play without internet. */
@CapacitorPlugin(name = "QuranAudio")
public class QuranAudioPlugin extends Plugin {
    private final AtomicBoolean cancel = new AtomicBoolean(false);
    private QuranStore store;

    private static boolean safe(String s) { return s != null && !s.isEmpty() && !s.contains("/") && !s.contains(".."); }

    private SharedPreferences prefs() { return getContext().getSharedPreferences("sakina_quran", Context.MODE_PRIVATE); }

    /** the saved choice (the phone when nothing was chosen) */
    private synchronized QuranStore store() {
        if (store != null) return store;
        SharedPreferences p = prefs();
        String kind = p.getString("kind", "internal");
        String label = p.getString("label", "");
        if ("folder".equals(kind) && p.getString("uri", null) != null) store = new QuranStore.Tree(getContext(), Uri.parse(p.getString("uri", "")), label);
        else if ("removable".equals(kind) && p.getString("path", null) != null) store = new QuranStore.Folder("removable", label, new File(p.getString("path", "")));
        else store = new QuranStore.Folder("internal", "This phone", QuranStore.internalRoot(getContext()));
        return store;
    }

    private static String idOf(QuranStore s) { return s instanceof QuranStore.Tree ? "folder:" + ((QuranStore.Tree) s).tree : s.kind + ":" + s.dir(); }

    private JSObject describe(QuranStore s, boolean space) {
        JSObject o = new JSObject();
        o.put("id", idOf(s));
        o.put("kind", s.kind);
        o.put("label", s.label);
        String d = s.dir();
        o.put("path", d != null ? d : ((QuranStore.Tree) s).tree.toString());
        boolean ok = s.available();
        o.put("available", ok);
        if (space && ok) { o.put("free", s.free()); o.put("total", s.total()); }
        return o;
    }

    @PluginMethod
    public void list(PluginCall call) {
        String reciter = call.getString("reciter");
        QuranStore s = store();
        JSObject r = new JSObject();
        r.put("dir", s.dir() != null ? s.dir() : "");
        r.put("missing", !s.available());
        r.put("place", s.label);
        JSArray files = new JSArray();
        JSObject uris = new JSObject();
        long bytes = 0;
        if (safe(reciter) && s.available()) for (Map.Entry<String, Object[]> e : s.files(reciter).entrySet()) {
            files.put(e.getKey());
            bytes += (Long) e.getValue()[0];
            if (e.getValue()[1] != null) uris.put(e.getKey(), e.getValue()[1]);
        }
        r.put("files", files);
        r.put("uris", uris);
        r.put("bytes", bytes);
        call.resolve(r);
    }

    /** { current, options[] } with free space of each place */
    @PluginMethod
    public void locations(PluginCall call) {
        new Thread(() -> {
            QuranStore cur = store();
            JSObject r = new JSObject();
            r.put("current", describe(cur, true));
            JSArray opts = new JSArray();
            for (QuranStore s : QuranStore.builtIn(getContext())) opts.put(describe(s, true));
            r.put("options", opts);
            r.put("canPick", true);
            call.resolve(r);
        }).start();
    }

    /** opens Android's folder picker; resolves with the folder as an option (not used yet until setLocation) */
    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        try { startActivityForResult(call, i, "folderPicked"); }
        catch (Exception e) { call.reject("This device has no folder picker. Choose the phone or an SD card / USB drive instead.", "nopicker"); }
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) { call.reject("No folder chosen", "cancelled"); return; }
        Uri tree = data.getData();
        try { getContext().getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); }
        catch (Exception ignored) { }
        String label = "Chosen folder";
        try (Cursor c = getContext().getContentResolver().query(DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)), new String[]{ DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) label = c.getString(0);
        } catch (Exception ignored) { }
        final String l = label;
        new Thread(() -> call.resolve(describe(new QuranStore.Tree(getContext(), tree, l), true))).start();
    }

    private QuranStore fromOption(JSObject o) {
        String kind = o.getString("kind", "internal");
        String label = o.getString("label", "");
        String path = o.getString("path", "");
        if ("folder".equals(kind)) return new QuranStore.Tree(getContext(), Uri.parse(path), label);
        if ("removable".equals(kind)) return new QuranStore.Folder("removable", label, new File(path));
        return new QuranStore.Folder("internal", "This phone", QuranStore.internalRoot(getContext()));
    }

    /** location: an option from locations()/pickFolder(); move: copy what is saved now to the new place (emits "move" progress) */
    @PluginMethod
    public void setLocation(PluginCall call) {
        JSObject o = call.getObject("location");
        boolean move = Boolean.TRUE.equals(call.getBoolean("move", false));
        if (o == null) { call.reject("no location"); return; }
        new Thread(() -> {
            QuranStore from = store(), to = fromOption(o);
            if (!to.available()) { call.reject("That place cannot be written to. Is the drive plugged in?", "unavailable"); return; }
            int moved = 0, failed = 0;
            if (move && from.available() && !idOf(from).equals(idOf(to))) {
                List<String[]> all = new ArrayList<>();
                for (String rec : from.reciters()) if (safe(rec)) for (String n : from.files(rec).keySet()) all.add(new String[]{ rec, n });
                cancel.set(false);
                int i = 0;
                for (String[] f : all) {
                    if (cancel.get()) break;
                    boolean ok = false;
                    try (InputStream in = from.open(f[0], f[1]); OutputStream out = to.create(f[0], f[1])) {
                        byte[] buf = new byte[65536]; int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        ok = true;
                    } catch (Exception e) { ok = false; }
                    ok = ok && to.commit(f[0], f[1]);
                    if (ok) moved++; else { failed++; to.dropPart(f[0], f[1]); }
                    JSObject p = new JSObject();
                    p.put("done", ++i); p.put("total", all.size()); p.put("failed", failed);
                    notifyListeners("move", p);
                }
                if (failed == 0 && !cancel.get()) for (String rec : from.reciters()) if (safe(rec)) from.deleteReciter(rec);
            }
            SharedPreferences.Editor e = prefs().edit().clear().putString("kind", to.kind).putString("label", to.label);
            if (to instanceof QuranStore.Tree) e.putString("uri", ((QuranStore.Tree) to).tree.toString());
            else if ("removable".equals(to.kind)) e.putString("path", to.dir());
            e.apply();
            synchronized (this) { store = to; }
            JSObject r = new JSObject();
            r.put("location", describe(to, true)); r.put("moved", moved); r.put("failed", failed); r.put("cancelled", cancel.get());
            call.resolve(r);
        }).start();
    }

    /** items: [{ name, url, alt? }] — downloads 4 at a time, skips files already saved, emits "progress". */
    @PluginMethod
    public void download(PluginCall call) {
        String reciter = call.getString("reciter");
        JSArray items = call.getArray("items", new JSArray());
        if (!safe(reciter)) { call.reject("bad reciter"); return; }
        QuranStore s = store();
        if (!s.available()) { call.reject("The place chosen for saving the Quran is not available. Is the drive plugged in?", "unavailable"); return; }
        cancel.set(false);
        final int total = items.length();
        AtomicInteger done = new AtomicInteger(0), failed = new AtomicInteger(0);
        new Thread(() -> {
            if (s instanceof QuranStore.Tree) ((QuranStore.Tree) s).cleanParts(reciter);
            final Map<String, Object[]> have = s.files(reciter);
            ExecutorService pool = Executors.newFixedThreadPool(4);
            for (int i = 0; i < total; i++) {
                final JSONObject it = items.optJSONObject(i);
                pool.execute(() -> {
                    if (cancel.get() || it == null) return;
                    String name = it.optString("name");
                    boolean ok = false;
                    if (safe(name)) {
                        ok = have.containsKey(name);
                        if (!ok) ok = fetch(it.optString("url"), s, reciter, name);
                        if (!ok && it.has("alt") && !it.isNull("alt")) ok = fetch(it.optString("alt"), s, reciter, name);
                    }
                    if (!ok) failed.incrementAndGet();
                    int d = done.incrementAndGet();
                    JSObject p = new JSObject();
                    p.put("reciter", reciter); p.put("done", d); p.put("total", total); p.put("failed", failed.get());
                    notifyListeners("progress", p);
                });
            }
            pool.shutdown();
            try { pool.awaitTermination(6, TimeUnit.HOURS); } catch (InterruptedException ignored) { }
            JSObject r = new JSObject();
            r.put("done", done.get()); r.put("failed", failed.get()); r.put("cancelled", cancel.get());
            call.resolve(r);
        }).start();
    }

    private boolean fetch(String url, QuranStore s, String reciter, String name) {
        if (url == null || !url.startsWith("https://")) return false;
        HttpURLConnection c = null;
        boolean ok = false;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(true);
            if (c.getResponseCode() != 200) return false;
            try (InputStream in = c.getInputStream(); OutputStream fo = s.create(reciter, name)) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) > 0) { if (cancel.get()) return false; fo.write(buf, 0, n); }
            }
            ok = s.commit(reciter, name);
            return ok;
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
            if (!ok) s.dropPart(reciter, name);
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) { cancel.set(true); call.resolve(); }

    /** names: [...] to delete some files, or none to delete the whole reciter. */
    @PluginMethod
    public void remove(PluginCall call) {
        String reciter = call.getString("reciter");
        if (!safe(reciter)) { call.reject("bad reciter"); return; }
        QuranStore s = store();
        JSArray names = call.getArray("names", null);
        new Thread(() -> {
            if (names != null) {
                List<String> ns = new ArrayList<>();
                for (int i = 0; i < names.length(); i++) { String n = names.optString(i); if (safe(n)) ns.add(n); }
                s.delete(reciter, ns);
            } else s.deleteReciter(reciter);
            call.resolve();
        }).start();
    }

    /** Writes a base64 PNG to the cache so the share sheet can attach it. Returns { uri }. */
    @PluginMethod
    public void saveShareImage(PluginCall call) {
        String data = call.getString("data");
        String name = call.getString("name", "sakina.png");
        if (data == null || !safe(name)) { call.reject("bad image"); return; }
        int comma = data.indexOf(',');
        if (comma >= 0) data = data.substring(comma + 1);
        try {
            File dir = new File(getContext().getCacheDir(), "share");
            if (!dir.exists()) dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File o : old) o.delete();
            File out = new File(dir, name);
            try (FileOutputStream fo = new FileOutputStream(out)) { fo.write(android.util.Base64.decode(data, android.util.Base64.DEFAULT)); }
            JSObject r = new JSObject();
            r.put("uri", android.net.Uri.fromFile(out).toString());
            call.resolve(r);
        } catch (Exception e) { call.reject("could not save image"); }
    }
}
