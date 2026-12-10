package app.sakina.duas;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.core.app.NotificationCompat;
import androidx.media.VolumeProviderCompat;
import java.io.File;
import org.json.JSONObject;

/**
 * Plays the adhan at a prayer time with the screen off and Sakina closed. Stops with the Stop button
 * on the notification, or (if allowed in Settings) by pressing a volume button, or when it ends.
 * Afterwards the notification stays with the prayer name and the dua after the adhan.
 */
public class AdhanService extends Service {
    static final String ACTION_START = "app.sakina.duas.ADHAN_START";
    static final String ACTION_TEST = "app.sakina.duas.ADHAN_TEST";
    static final String ACTION_STOP = "app.sakina.duas.ADHAN_STOP";
    static final String CH_ADHAN = "adhan_playing";
    static final String CH_TIME = "prayer_time";
    private static final int ID = 7120, ID_DONE = 7122;

    static final String DUA_AR = "اللَّهُمَّ رَبَّ هَذِهِ الدَّعْوَةِ التَّامَّةِ، وَالصَّلَاةِ الْقَائِمَةِ، آتِ مُحَمَّدًا الْوَسِيلَةَ وَالْفَضِيلَةَ، وَابْعَثْهُ مَقَامًا مَحْمُودًا الَّذِي وَعَدْتَهُ";
    static final String DUA_EN = "O Allah, Lord of this perfect call and of the prayer about to be established, grant Muhammad al-Wasilah and excellence, and raise him to the praised station You promised him. (Bukhari 614)";

    static volatile boolean running = false;
    private final Handler h = new Handler(Looper.getMainLooper());
    private MediaPlayer mp;
    private MediaSessionCompat session;
    private PowerManager.WakeLock wake;
    private AudioManager am;
    private AudioFocusRequest focus;
    private JSONObject event = new JSONObject();

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) { if (running && mp != null) finish(true); else stopSelf(); return START_NOT_STICKY; }

        JSONObject e = null;
        if (ACTION_TEST.equals(action)) {
            try {
                e = new JSONObject().put("at", System.currentTimeMillis()).put("key", "test").put("name", intent.getStringExtra("name"))
                    .put("kind", "adhan").put("sound", intent.getStringExtra("sound")).put("place", "Test");
            } catch (Exception ignored) { }
        } else if (intent != null) e = AdhanAlarm.eventAt(this, intent.getLongExtra("at", 0));
        event = e != null ? e : new JSONObject();

        startFg(build(true));
        running = true;
        stopPlayer();
        boolean played = false;
        if (e != null && "adhan".equals(e.optString("kind")) && !inCall()) played = play(e.optString("sound", ""));
        if (!played) {
            // a plain notification with the phone's sound (no adhan chosen, or on a call)
            finish(false);
            postDone(this, event, true);
            return START_NOT_STICKY;
        }
        return START_NOT_STICKY;
    }

    private boolean inCall() {
        try {
            AudioManager a = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            int m = a.getMode();
            return m == AudioManager.MODE_IN_CALL || m == AudioManager.MODE_IN_COMMUNICATION;
        } catch (Exception ex) { return false; }
    }

    private AudioAttributes attrs() {
        return new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
    }

    private boolean play(String path) {
        if (path == null || path.isEmpty()) return false;
        try {
            mp = new MediaPlayer();
            mp.setAudioAttributes(attrs());
            if (path.startsWith("/")) {
                if (!new File(path).exists()) { stopPlayer(); return false; }
                mp.setDataSource(path);
            } else {
                try (AssetFileDescriptor fd = getAssets().openFd(path)) { mp.setDataSource(fd.getFileDescriptor(), fd.getStartOffset(), fd.getLength()); }
            }
            mp.setOnCompletionListener(p -> finish(true));
            mp.setOnErrorListener((p, w, x) -> { finish(true); return true; });
            mp.prepare();
            wake();
            requestFocus();
            mp.start();
            int limit = AdhanAlarm.config(this).optInt("length", 0);
            if (limit > 0 && !"test".equals(event.optString("key"))) h.postDelayed(() -> finish(true), limit * 1000L);
            h.postDelayed(() -> finish(true), 10 * 60 * 1000L); // never longer than 10 minutes
            if (AdhanAlarm.config(this).optBoolean("volumeStop", true)) volumeKeysStop();
            return true;
        } catch (Exception ex) {
            stopPlayer();
            return false;
        }
    }

    /** Pressing volume up or down while the adhan plays stops it (like most adhan apps). */
    private void volumeKeysStop() {
        try {
            session = new MediaSessionCompat(this, "SakinaAdhan");
            session.setPlaybackState(new PlaybackStateCompat.Builder()
                .setState(PlaybackStateCompat.STATE_PLAYING, 0, 1f)
                .setActions(PlaybackStateCompat.ACTION_STOP | PlaybackStateCompat.ACTION_PAUSE | PlaybackStateCompat.ACTION_PLAY_PAUSE)
                .build());
            session.setCallback(new MediaSessionCompat.Callback() {
                @Override public void onStop() { finish(true); }
                @Override public void onPause() { finish(true); }
            });
            session.setPlaybackToRemote(new VolumeProviderCompat(VolumeProviderCompat.VOLUME_CONTROL_RELATIVE, 10, 5) {
                @Override public void onAdjustVolume(int direction) { if (direction != 0) h.post(() -> finish(true)); }
            });
            session.setActive(true);
        } catch (Exception ignored) { }
    }

    private void startFg(Notification n) {
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(ID, n);
    }

    static void channels(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT < 26) return;
        if (nm.getNotificationChannel(CH_ADHAN) == null) {
            NotificationChannel ch = new NotificationChannel(CH_ADHAN, "Adhan", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Shown while the adhan plays, with a Stop button");
            ch.setSound(null, null); // the adhan itself is the sound
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        if (nm.getNotificationChannel(CH_TIME) == null) {
            NotificationChannel ch = new NotificationChannel(CH_TIME, "Prayer time", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("It is time to pray (with the phone's notification sound when no adhan plays)");
            ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
    }

    private static PendingIntent openApp(Context c) {
        int pf = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, 44, open, pf);
    }

    private static String title(JSONObject e) {
        return "It is time for " + e.optString("name", "prayer");
    }

    private Notification build(boolean playing) {
        channels(this);
        int pf = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent stop = PendingIntent.getService(this, 45, new Intent(this, AdhanService.class).setAction(ACTION_STOP), pf);
        boolean vol = AdhanAlarm.config(this).optBoolean("volumeStop", true);
        String place = event.optString("place", "");
        return new NotificationCompat.Builder(this, CH_ADHAN)
            .setSmallIcon(R.drawable.ic_stat_sakina)
            .setContentTitle(title(event))
            .setContentText((place.isEmpty() ? "" : place + " · ") + (vol ? "Press a volume button or Stop to end the adhan" : "Tap Stop to end the adhan"))
            .setContentIntent(openApp(this))
            .setDeleteIntent(stop)
            .setOngoing(playing)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(0, "Stop adhan", stop)
            .build();
    }

    /** The notification that stays after the adhan: the prayer and the dua after the adhan. */
    static void postDone(Context c, JSONObject e, boolean withSound) {
        if ("test".equals(e.optString("key"))) return;
        channels(c);
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        boolean dua = AdhanAlarm.config(c).optBoolean("dua", true);
        String place = e.optString("place", "");
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, withSound ? CH_TIME : CH_ADHAN)
            .setSmallIcon(R.drawable.ic_stat_sakina)
            .setContentTitle(title(e))
            .setContentText(dua ? "Dua after the adhan: " + DUA_EN : (place.isEmpty() ? "Time to pray" : place))
            .setContentIntent(openApp(c))
            .setAutoCancel(true)
            .setTimeoutAfter(60 * 60 * 1000L)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        if (!withSound) b.setSilent(true);
        if (dua) b.setStyle(new NotificationCompat.BigTextStyle().bigText(DUA_AR + "\n\n" + DUA_EN));
        nm.notify(ID_DONE, b.build());
    }

    private void wake() {
        try {
            if (wake == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Sakina:adhan");
                wake.setReferenceCounted(false);
            }
            if (!wake.isHeld()) wake.acquire(11 * 60 * 1000L);
        } catch (Exception ignored) { }
    }

    private void requestFocus() {
        try {
            am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (Build.VERSION.SDK_INT >= 26) {
                focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(attrs()).build();
                am.requestAudioFocus(focus);
            } else am.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
        } catch (Exception ignored) { }
    }

    private void stopPlayer() {
        if (mp != null) { try { mp.stop(); } catch (Exception ignored) { } try { mp.release(); } catch (Exception ignored) { } mp = null; }
        if (session != null) { try { session.setActive(false); session.release(); } catch (Exception ignored) { } session = null; }
    }

    private boolean finished = false;
    private void finish(boolean leaveNote) {
        if (finished) return;
        finished = true;
        h.removeCallbacksAndMessages(null);
        stopPlayer();
        stopForeground(true);
        if (leaveNote) postDone(this, event, false);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        h.removeCallbacksAndMessages(null);
        stopPlayer();
        try { if (am != null) { if (Build.VERSION.SDK_INT >= 26 && focus != null) am.abandonAudioFocusRequest(focus); else am.abandonAudioFocus(null); } } catch (Exception ignored) { }
        try { if (wake != null && wake.isHeld()) wake.release(); } catch (Exception ignored) { }
        super.onDestroy();
    }
}
