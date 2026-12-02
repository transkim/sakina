package app.sakina.duas;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.os.StatFs;
import android.os.storage.StorageManager;
import android.os.storage.StorageVolume;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.system.Os;
import android.system.StructStatVfs;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Where offline Quran recitation is kept: a folder on the phone, on an SD card / USB drive
 * (the app's own folder there, no permission needed), or any folder the user picks (Storage Access Framework).
 * Layout is always <root>/<reciter>/<001001.mp3>.
 */
abstract class QuranStore {
    final String kind, label;
    QuranStore(String kind, String label) { this.kind = kind; this.label = label; }

    abstract boolean available();
    /** free bytes on the drive, or -1 when unknown */
    abstract long free();
    abstract long total();
    /** absolute folder path for file locations, null for a picked folder */
    abstract String dir();
    /** saved files of a reciter: name -> [size, playable uri or null] */
    abstract Map<String, Object[]> files(String reciter);
    abstract List<String> reciters();
    abstract OutputStream create(String reciter, String name) throws Exception;
    /** make the ".part" file the final one */
    abstract boolean commit(String reciter, String name);
    /** remove a failed ".part" file */
    abstract void dropPart(String reciter, String name);
    abstract void delete(String reciter, List<String> names);
    abstract void deleteReciter(String reciter);
    abstract InputStream open(String reciter, String name) throws Exception;

    // ---------------- a normal folder ----------------
    static class Folder extends QuranStore {
        final File root;
        Folder(String kind, String label, File root) { super(kind, label); this.root = root; }

        boolean available() {
            File p = root.getParentFile();
            return p != null && p.exists() && p.canWrite();
        }
        private File probe() { return root.exists() ? root : root.getParentFile(); }
        long free() { try { return new StatFs(probe().getPath()).getAvailableBytes(); } catch (Exception e) { return -1; } }
        long total() { try { return new StatFs(probe().getPath()).getTotalBytes(); } catch (Exception e) { return -1; } }
        String dir() { return root.getAbsolutePath(); }
        Map<String, Object[]> files(String reciter) {
            Map<String, Object[]> out = new LinkedHashMap<>();
            File[] fs = new File(root, reciter).listFiles();
            if (fs != null) for (File f : fs) if (f.getName().endsWith(".mp3") && f.length() > 0) out.put(f.getName(), new Object[]{ f.length(), null });
            return out;
        }
        List<String> reciters() {
            List<String> out = new ArrayList<>();
            File[] fs = root.listFiles();
            if (fs != null) for (File f : fs) if (f.isDirectory()) out.add(f.getName());
            return out;
        }
        OutputStream create(String reciter, String name) throws Exception {
            File d = new File(root, reciter);
            if (!d.exists() && !d.mkdirs()) throw new Exception("cannot create folder");
            return new FileOutputStream(new File(d, name + ".part"));
        }
        boolean commit(String reciter, String name) {
            File tmp = new File(new File(root, reciter), name + ".part");
            return tmp.length() > 0 && tmp.renameTo(new File(new File(root, reciter), name));
        }
        void dropPart(String reciter, String name) { new File(new File(root, reciter), name + ".part").delete(); }
        void delete(String reciter, List<String> names) { for (String n : names) new File(new File(root, reciter), n).delete(); }
        void deleteReciter(String reciter) {
            File d = new File(root, reciter);
            File[] fs = d.listFiles();
            if (fs != null) for (File f : fs) f.delete();
            d.delete();
        }
        InputStream open(String reciter, String name) throws Exception { return new FileInputStream(new File(new File(root, reciter), name)); }
    }

    // ---------------- a folder the user picked (content:// tree) ----------------
    static class Tree extends QuranStore {
        static final String TOP = "Sakina Quran";
        final Context ctx;
        final Uri tree;
        private final Map<String, String> dirIds = new java.util.concurrent.ConcurrentHashMap<>();
        /** reciter -> (file name -> document id), filled by files() and kept up to date while saving */
        private final Map<String, Map<String, String>> known = new java.util.concurrent.ConcurrentHashMap<>();
        private final Map<String, Uri> parts = new java.util.concurrent.ConcurrentHashMap<>();
        Tree(Context ctx, Uri tree, String label) { super("folder", label); this.ctx = ctx; this.tree = tree; }

        private ContentResolver cr() { return ctx.getContentResolver(); }
        private Uri doc(String id) { return DocumentsContract.buildDocumentUriUsingTree(tree, id); }

        /** child name -> [docId, size, mime] */
        private Map<String, Object[]> children(String parentId) {
            Map<String, Object[]> out = new LinkedHashMap<>();
            Uri q = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId);
            try (Cursor c = cr().query(q, new String[]{ Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_SIZE, Document.COLUMN_MIME_TYPE }, null, null, null)) {
                if (c != null) while (c.moveToNext()) out.put(c.getString(1), new Object[]{ c.getString(0), c.isNull(2) ? 0L : c.getLong(2), c.getString(3) });
            } catch (Exception ignored) { }
            return out;
        }
        private String baseId() { return DocumentsContract.getTreeDocumentId(tree); }
        /** id of a sub folder (created when make is true), or null */
        private synchronized String folder(String parentId, String name, boolean make) {
            String key = parentId + "/" + name;
            String id = dirIds.get(key);
            if (id != null) return id;
            Object[] f = children(parentId).get(name);
            if (f != null && Document.MIME_TYPE_DIR.equals(f[2])) id = (String) f[0];
            else if (make) {
                try {
                    Uri u = DocumentsContract.createDocument(cr(), doc(parentId), Document.MIME_TYPE_DIR, name);
                    if (u != null) id = DocumentsContract.getDocumentId(u);
                } catch (Exception ignored) { }
            }
            if (id != null) dirIds.put(key, id);
            return id;
        }
        private String top(boolean make) { return folder(baseId(), TOP, make); }
        private String recDir(String reciter, boolean make) { String t = top(make); return t == null ? null : folder(t, reciter, make); }

        boolean available() {
            try (Cursor c = cr().query(doc(baseId()), new String[]{ Document.COLUMN_DOCUMENT_ID }, null, null, null)) { return c != null && c.moveToFirst(); }
            catch (Exception e) { return false; }
        }
        private StructStatVfs vfs() {
            String t = top(true);
            if (t == null) return null;
            Uri probe = null;
            try {
                probe = DocumentsContract.createDocument(cr(), doc(t), "application/octet-stream", ".space-check");
                if (probe == null) return null;
                try (ParcelFileDescriptor pfd = cr().openFileDescriptor(probe, "w")) { return pfd == null ? null : Os.fstatvfs(pfd.getFileDescriptor()); }
            } catch (Exception e) { return null; }
            finally { if (probe != null) try { DocumentsContract.deleteDocument(cr(), probe); } catch (Exception ignored) { } }
        }
        private StructStatVfs last;
        long free() { last = vfs(); return last == null ? -1 : last.f_bavail * last.f_frsize; }
        long total() { if (last == null) last = vfs(); return last == null ? -1 : last.f_blocks * last.f_frsize; }
        String dir() { return null; }
        Map<String, Object[]> files(String reciter) {
            Map<String, Object[]> out = new LinkedHashMap<>();
            Map<String, String> ids = new java.util.concurrent.ConcurrentHashMap<>();
            String d = recDir(reciter, false);
            if (d != null) for (Map.Entry<String, Object[]> e : children(d).entrySet()) {
                long size = (Long) e.getValue()[1];
                String id = (String) e.getValue()[0];
                if (e.getKey().endsWith(".mp3") && size > 0) { out.put(e.getKey(), new Object[]{ size, doc(id).toString() }); ids.put(e.getKey(), id); }
            }
            known.put(reciter, ids);
            return out;
        }
        /** remove ".part" files left by an interrupted download (call before a download starts) */
        void cleanParts(String reciter) {
            String d = recDir(reciter, false);
            if (d == null) return;
            for (Map.Entry<String, Object[]> e : children(d).entrySet())
                if (e.getKey().endsWith(".part")) try { DocumentsContract.deleteDocument(cr(), doc((String) e.getValue()[0])); } catch (Exception ignored) { }
        }
        private Map<String, String> ids(String reciter) { Map<String, String> m = known.get(reciter); if (m == null) { files(reciter); m = known.get(reciter); } return m; }
        List<String> reciters() {
            List<String> out = new ArrayList<>();
            String t = top(false);
            if (t != null) for (Map.Entry<String, Object[]> e : children(t).entrySet()) if (Document.MIME_TYPE_DIR.equals(e.getValue()[2])) out.add(e.getKey());
            return out;
        }
        OutputStream create(String reciter, String name) throws Exception {
            String d = recDir(reciter, true);
            if (d == null) throw new Exception("cannot create folder");
            Uri u = DocumentsContract.createDocument(cr(), doc(d), "application/octet-stream", name + ".part");
            if (u == null) throw new Exception("cannot create file");
            parts.put(reciter + "/" + name, u);
            OutputStream os = cr().openOutputStream(u, "w");
            if (os == null) throw new Exception("cannot write");
            return os;
        }
        boolean commit(String reciter, String name) {
            Uri tmp = parts.remove(reciter + "/" + name);
            if (tmp == null) return false;
            try {
                Uri u = DocumentsContract.renameDocument(cr(), tmp, name);
                if (u == null) { DocumentsContract.deleteDocument(cr(), tmp); return false; }
                ids(reciter).put(name, DocumentsContract.getDocumentId(u));
                return true;
            } catch (Exception e) {
                try { DocumentsContract.deleteDocument(cr(), tmp); } catch (Exception ignored) { }
                return false;
            }
        }
        void dropPart(String reciter, String name) {
            Uri tmp = parts.remove(reciter + "/" + name);
            if (tmp != null) try { DocumentsContract.deleteDocument(cr(), tmp); } catch (Exception ignored) { }
        }
        void delete(String reciter, List<String> names) {
            Map<String, String> m = ids(reciter);
            for (String n : names) {
                String id = m.remove(n);
                if (id != null) try { DocumentsContract.deleteDocument(cr(), doc(id)); } catch (Exception ignored) { }
            }
        }
        void deleteReciter(String reciter) {
            String d = recDir(reciter, false);
            if (d == null) return;
            try { DocumentsContract.deleteDocument(cr(), doc(d)); } catch (Exception ignored) { }
            dirIds.clear();
            known.remove(reciter);
        }
        InputStream open(String reciter, String name) throws Exception {
            String id = ids(reciter).get(name);
            if (id == null) throw new Exception("missing");
            return cr().openInputStream(doc(id));
        }
    }

    // ---------------- the choices ----------------
    static File internalRoot(Context ctx) { return new File(ctx.getFilesDir(), "quran"); }

    /** This phone, plus every SD card / USB drive Android lets apps write to. */
    static List<QuranStore> builtIn(Context ctx) {
        List<QuranStore> out = new ArrayList<>();
        out.add(new Folder("internal", "This phone", internalRoot(ctx)));
        File[] ext = ctx.getExternalFilesDirs(null);
        StorageManager sm = (StorageManager) ctx.getSystemService(Context.STORAGE_SERVICE);
        for (int i = 1; i < ext.length; i++) { // [0] is the phone's own shared storage, same space as "This phone"
            File d = ext[i];
            if (d == null) continue;
            String label = "SD card or USB drive";
            try {
                StorageVolume v = sm.getStorageVolume(d);
                if (v != null) label = v.getDescription(ctx);
            } catch (Exception ignored) { }
            out.add(new Folder("removable", label, new File(d, "quran")));
        }
        return out;
    }
}
