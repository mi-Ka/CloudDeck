package app.clouddeck;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Sucht einmal taeglich in den GitHub-Releases nach einer neueren APK und installiert sie, waehrend die App nicht offen ist.
 * Android selbst laesst nur Updates mit demselben Signaturschluessel zu.
 */
public class Update extends JobService {
    private static final int ID = 2;
    private static final int MAX_BYTES = 50 * 1024 * 1024;
    /** Dateiname im Release: CloudDeck-(versionCode).apk */
    private static final Pattern ASSET = Pattern.compile("CloudDeck-(\\d{1,9})\\.apk");

    static class Release { int version; String url, sha256; }

    static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (c.getString(R.string.update_repo).isEmpty() || js.getPendingJob(ID) != null) return;
        js.schedule(new JobInfo.Builder(ID, new ComponentName(c, Update.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(24 * 3600000L).setPersisted(true).build());
    }

    private static byte[] get(String url) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        try {
            h.setConnectTimeout(20000);
            h.setReadTimeout(60000);
            h.setRequestProperty("User-Agent", "CloudDeck");
            if (h.getResponseCode() != 200) throw new IOException("GitHub antwortet mit Fehler " + h.getResponseCode());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            try (InputStream in = h.getInputStream()) {
                for (int n; (n = in.read(buf)) > 0; ) {
                    out.write(buf, 0, n);
                    if (out.size() > MAX_BYTES) throw new IOException("Datei zu groß");
                }
            }
            return out.toByteArray();
        } finally {
            h.disconnect();
        }
    }

    /** Neuere Version oder null. */
    static Release find(Context c) throws Exception {
        String repo = c.getString(R.string.update_repo);
        JSONArray assets = new JSONObject(new String(get("https://api.github.com/repos/" + repo + "/releases/latest"), "UTF-8")).getJSONArray("assets");
        long mine = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).getLongVersionCode();
        for (int i = 0; i < assets.length(); i++) {
            JSONObject a = assets.getJSONObject(i);
            Matcher m = ASSET.matcher(a.getString("name"));
            if (!m.matches() || Integer.parseInt(m.group(1)) <= mine) continue;
            Release r = new Release();
            r.version = Integer.parseInt(m.group(1));
            r.url = a.getString("browser_download_url");
            r.sha256 = a.optString("digest").replace("sha256:", "");
            if (!r.url.startsWith("https://github.com/" + repo + "/releases/download/")) throw new IOException("Unerwartete Adresse");
            return r;
        }
        return null;
    }

    static void install(Context c, Release r) throws Exception {
        byte[] apk = get(r.url);
        if (r.sha256.matches("[0-9a-f]{64}")) {
            StringBuilder hex = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(apk)) hex.append(String.format("%02x", b));
            if (!hex.toString().equals(r.sha256)) throw new IOException("Prüfsumme stimmt nicht");
        }
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo old : pi.getMySessions()) pi.abandonSession(old.getSessionId());
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName()); // nur diese App, nichts anderes
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (OutputStream o = s.openWrite("base.apk", 0, apk.length)) {
                o.write(apk);
                s.fsync(o);
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0); // System traegt den Status ein
            s.commit(PendingIntent.getBroadcast(c, id, new Intent(c, Result.class), flags).getIntentSender());
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        // Beim Installieren beendet Android die App: nicht, waehrend sie offen ist.
        if (MainActivity.visible || !getPackageManager().canRequestPackageInstalls()) return false;
        new Thread(() -> {
            try {
                Release r = find(this);
                if (r != null && !MainActivity.visible) install(this, r);
            } catch (Exception e) {
                Log.w("CloudDeck", "Update-Suche", e); // morgen erneut
            }
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return false; }

    /** Ergebnis der Installation. Will Android doch eine Bestaetigung, fragt eine Benachrichtigung danach. */
    public static class Result extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent i) {
            int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_SUCCESS) return;
            if (status != PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Log.w("CloudDeck", "Update: " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
                return;
            }
            Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm == null) return;
            confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (MainActivity.visible) { c.startActivity(confirm); return; }
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel("updates", "App-Updates", NotificationManager.IMPORTANCE_DEFAULT));
            nm.notify(ID, new Notification.Builder(c, "updates").setSmallIcon(R.drawable.ic_mehr).setAutoCancel(true)
                    .setContentTitle("Update für CloudDeck bereit").setContentText("Zum Installieren tippen")
                    .setContentIntent(PendingIntent.getActivity(c, 1, confirm, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
        }
    }
}
