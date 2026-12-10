package app.sakina.duas;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Adhan at the prayer times, even when Sakina is closed. The app hands over the coming prayer times
 * (about 30 days); this receiver sets one exact alarm for the next adhan and one for the reminder
 * before it, starts AdhanService when it fires, and sets the next one. Re-arms after a reboot,
 * an app update or a clock change.
 *
 * events: [{ at (ms), key, name, kind: "adhan" | "notify", sound: path or "", place }]
 * config: { before (minutes, 0 = off), volumeStop, fullAdhan, dua }
 */
public class AdhanAlarm extends BroadcastReceiver {
    static final String ACTION_FIRE = "app.sakina.duas.ADHAN_FIRE";
    static final String ACTION_BEFORE = "app.sakina.duas.ADHAN_BEFORE";
    static final String PREFS = "sakina_adhan";
    static final String CH_BEFORE = "adhan_before";
    private static final int RC_FIRE = 40, RC_BEFORE = 41, NID_BEFORE = 7121;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static void save(Context c, String eventsJson, String configJson) {
        prefs(c).edit().putString("events", eventsJson).putString("config", configJson).apply();
    }

    static JSONArray events(Context c) {
        try { return new JSONArray(prefs(c).getString("events", "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    static JSONObject config(Context c) {
        try { return new JSONObject(prefs(c).getString("config", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    /** The first event at or after `from` (ms), or null. */
    static JSONObject nextEvent(Context c, long from) {
        JSONArray a = events(c);
        JSONObject best = null;
        for (int i = 0; i < a.length(); i++) {
            JSONObject e = a.optJSONObject(i);
            if (e == null) continue;
            long at = e.optLong("at");
            if (at >= from && (best == null || at < best.optLong("at"))) best = e;
        }
        return best;
    }

    static JSONObject eventAt(Context c, long at) {
        JSONArray a = events(c);
        for (int i = 0; i < a.length(); i++) {
            JSONObject e = a.optJSONObject(i);
            if (e != null && e.optLong("at") == at) return e;
        }
        return null;
    }

    private static PendingIntent pi(Context c, String action, int rc, long at) {
        Intent i = new Intent(c, AdhanAlarm.class).setAction(action).putExtra("at", at);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(c, rc, i, flags);
    }

    private static void setExact(AlarmManager am, Context c, long at, PendingIntent p, boolean clock) {
        try {
            if (clock && Build.VERSION.SDK_INT >= 21) {
                // shows as an alarm clock to the system: most reliable on phones that are strict with apps in the background
                Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
                PendingIntent show = PendingIntent.getActivity(c, 42, open, f);
                if (AdhkarAlarm.canExact(c)) { am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), p); return; }
            }
            if (AdhkarAlarm.canExact(c) && Build.VERSION.SDK_INT >= 23) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
            else if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
            else am.setExact(AlarmManager.RTC_WAKEUP, at, p);
        } catch (SecurityException e) {
            if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
            else am.set(AlarmManager.RTC_WAKEUP, at, p);
        }
    }

    static void armAll(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        am.cancel(pi(c, ACTION_FIRE, RC_FIRE, 0));
        am.cancel(pi(c, ACTION_BEFORE, RC_BEFORE, 0));
        long now = System.currentTimeMillis();
        JSONObject next = nextEvent(c, now + 1000);
        if (next == null) return;
        long at = next.optLong("at");
        setExact(am, c, at, pi(c, ACTION_FIRE, RC_FIRE, at), "adhan".equals(next.optString("kind")));
        int before = config(c).optInt("before", 0);
        if (before > 0) {
            // the reminder for the next prayer whose reminder time is still ahead
            JSONObject b = nextEvent(c, now + 1000 + before * 60000L);
            if (b != null) {
                long bat = b.optLong("at") - before * 60000L;
                setExact(am, c, bat, pi(c, ACTION_BEFORE, RC_BEFORE, b.optLong("at")), false);
            }
        }
    }

    static void start(Context c, long at) {
        Intent i = new Intent(c, AdhanService.class).setAction(AdhanService.ACTION_START).putExtra("at", at);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
        else c.startService(i);
    }

    private static void remindBefore(Context c, JSONObject e) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CH_BEFORE) == null) {
            NotificationChannel ch = new NotificationChannel(CH_BEFORE, "Before the adhan", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("A reminder a few minutes before the prayer time");
            nm.createNotificationChannel(ch);
        }
        int before = config(c).optInt("before", 0);
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        nm.notify(NID_BEFORE, new NotificationCompat.Builder(c, CH_BEFORE)
            .setSmallIcon(R.drawable.ic_stat_sakina)
            .setContentTitle(e.optString("name") + " in " + before + " minutes")
            .setContentText("Time to prepare for " + e.optString("name") + ". Make wudu and get ready.")
            .setContentIntent(PendingIntent.getActivity(c, 43, open, f))
            .setAutoCancel(true)
            .setTimeoutAfter(before * 60000L)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .build());
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        String action = intent.getAction();
        long at = intent.getLongExtra("at", 0);
        try {
            if (ACTION_FIRE.equals(action)) {
                JSONObject e = eventAt(c, at);
                // a late alarm (phone was off) more than 10 minutes after the time stays quiet
                if (e != null && System.currentTimeMillis() - at < 10 * 60000L) start(c, at);
            } else if (ACTION_BEFORE.equals(action)) {
                JSONObject e = eventAt(c, at);
                if (e != null && System.currentTimeMillis() < at) remindBefore(c, e);
            }
        } catch (Exception ignored) { }
        armAll(c);
    }
}
