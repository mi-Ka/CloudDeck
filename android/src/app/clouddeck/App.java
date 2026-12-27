package app.clouddeck;

import android.app.ActivityManager;
import android.app.Application;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Haelt Abstuerze fest. Der Bericht bleibt auf dem Geraet, bis der Nutzer ihn selbst kopiert. */
public class App extends Application {
    /** So lange startet der Hintergrunddienst nach einem Absturz nicht von allein; bis dahin sieht der Wecker nach. */
    private static final long PAUSE = 60 * 60000L;

    @Override
    public void onCreate() {
        super.onCreate();
        Thread.UncaughtExceptionHandler system = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, e) -> {
            try { note(this, thread.getName(), e); } catch (Throwable ignored) { /* der urspruengliche Fehler zaehlt */ }
            if (system != null) system.uncaughtException(thread, e);
        });
    }

    static void note(Context c, String thread, Throwable e) {
        StringWriter w = new StringWriter();
        e.printStackTrace(new PrintWriter(w));
        String trace = w.toString();
        Store.prefs(c).edit().putLong("absturz-zeit", System.currentTimeMillis())
                .putString("absturz", thread + ": " + trace.substring(0, Math.min(6000, trace.length()))).commit(); // sofort: gleich endet die App
    }

    static boolean unstable(Context c) {
        long ago = System.currentTimeMillis() - Store.prefs(c).getLong("absturz-zeit", 0);
        return ago >= 0 && ago < PAUSE;
    }

    /** Leer, wenn es nichts zu berichten gibt. */
    static String report(Context c) {
        SharedPreferences p = Store.prefs(c);
        SimpleDateFormat day = new SimpleDateFormat("dd.MM. HH:mm:ss", Locale.GERMANY);
        StringBuilder s = new StringBuilder();
        if (Build.VERSION.SDK_INT >= 30) {
            for (ApplicationExitInfo i : c.getSystemService(ActivityManager.class).getHistoricalProcessExitReasons(null, 0, 8)) {
                String why = reason(i.getReason());
                if (why != null) s.append(day.format(new Date(i.getTimestamp()))).append(' ').append(why).append(" (").append(i.getDescription()).append(")\n");
            }
        }
        String crash = p.getString("absturz", "");
        if (!crash.isEmpty()) s.append('\n').append(day.format(new Date(p.getLong("absturz-zeit", 0)))).append(' ').append(crash);
        if (s.length() == 0) return "";
        String version = "?";
        try { version = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (android.content.pm.PackageManager.NameNotFoundException e) { /* gibt es immer */ }
        String all = "CloudDeck " + version + ", Android " + Build.VERSION.RELEASE + ", " + Build.MANUFACTURER + " " + Build.MODEL + "\n" + s;
        return all.replaceAll("[\\w.+-]+@[\\w.-]+", "(Adresse)");
    }

    /** Nur Fehler; normales Beenden durch Nutzer, Update oder Speichermangel gehoert nicht dazu. */
    private static String reason(int r) {
        switch (r) {
            case ApplicationExitInfo.REASON_CRASH: return "Absturz";
            case ApplicationExitInfo.REASON_CRASH_NATIVE: return "Absturz im Systemteil";
            case ApplicationExitInfo.REASON_ANR: return "Reagierte nicht";
            case ApplicationExitInfo.REASON_INITIALIZATION_FAILURE: return "Start fehlgeschlagen";
            case ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE: return "Zu viel Akku oder Speicher";
            default: return null;
        }
    }
}
