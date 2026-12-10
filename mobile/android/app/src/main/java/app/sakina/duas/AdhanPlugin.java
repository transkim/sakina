package app.sakina.duas;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Adhan at prayer times (AdhanAlarm + AdhanService), and a settings backup file in Downloads. */
@CapacitorPlugin(name = "Adhan")
public class AdhanPlugin extends Plugin {

    /** events: [{ at, key, name, kind, sound, place }], config: { before, volumeStop, length, dua } */
    @PluginMethod
    public void schedule(PluginCall call) {
        JSArray events = call.getArray("events", new JSArray());
        JSObject config = call.getObject("config", new JSObject());
        AdhanAlarm.save(getContext(), events.toString(), config.toString());
        AdhanAlarm.armAll(getContext());
        JSObject r = new JSObject();
        r.put("exact", AdhkarAlarm.canExact(getContext()));
        JSONObject next = AdhanAlarm.nextEvent(getContext(), System.currentTimeMillis() + 1000);
        if (next != null) { r.put("next", next.optLong("at")); r.put("nextName", next.optString("name")); }
        call.resolve(r);
    }

    /** Plays the adhan now so it can be heard (and the volume set). */
    @PluginMethod
    public void test(PluginCall call) {
        Intent i = new Intent(getContext(), AdhanService.class).setAction(AdhanService.ACTION_TEST)
            .putExtra("sound", call.getString("sound", "")).putExtra("name", call.getString("name", "Test"));
        try {
            if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(i); else getContext().startService(i);
            call.resolve();
        } catch (Exception e) { call.reject(e.getMessage()); }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try { if (AdhanService.running) getContext().startService(new Intent(getContext(), AdhanService.class).setAction(AdhanService.ACTION_STOP)); } catch (Exception ignored) { }
        call.resolve();
    }

    @PluginMethod
    public void playing(PluginCall call) {
        JSObject r = new JSObject();
        r.put("playing", AdhanService.running);
        call.resolve(r);
    }

    /**
     * Writes the settings backup to Downloads/Sakina so it survives even if Sakina is uninstalled.
     * Returns { where } for the message to the user.
     */
    @PluginMethod
    public void saveBackup(PluginCall call) {
        String json = call.getString("json", "");
        String name = call.getString("name", "sakina-backup.json");
        if (json.isEmpty() || name.contains("/") || name.contains("..")) { call.reject("bad backup"); return; }
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Sakina");
                Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("no Downloads");
                try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) { out.write(bytes); }
            } else {
                File dir = new File(getContext().getExternalFilesDir(null), "backup");
                if (!dir.exists()) dir.mkdirs();
                try (FileOutputStream out = new FileOutputStream(new File(dir, name))) { out.write(bytes); }
            }
            JSObject r = new JSObject();
            r.put("where", Build.VERSION.SDK_INT >= 29 ? "Downloads/Sakina/" + name : "Android/data/app.sakina.duas/files/backup/" + name);
            call.resolve(r);
        } catch (Exception e) { call.reject("Could not save the backup: " + e.getMessage()); }
    }
}
