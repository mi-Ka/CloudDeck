package app.clouddeck;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;

/** Zahl am App-Symbol ohne Benachrichtigung. Android kennt das nicht; Samsung hat dafuer einen eigenen, nicht dokumentierten Speicher. */
final class Badge {
    private static final Uri APPS = Uri.parse("content://com.sec.badge/apps");
    private static int sent = -1;

    static synchronized void set(Context c, int n) {
        if (n == sent || !"samsung".equalsIgnoreCase(Build.MANUFACTURER)) return;
        sent = n; // auch bei Ablehnung nur einmal je Aenderung versuchen
        try {
            Intent start = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
            if (start == null || start.getComponent() == null) return;
            ContentValues v = new ContentValues();
            v.put("badgecount", n);
            ContentResolver r = c.getContentResolver();
            boolean ok = r.update(APPS, v, "package=?", new String[] {c.getPackageName()}) > 0;
            if (!ok) {
                v.put("package", c.getPackageName());
                v.put("class", start.getComponent().getClassName());
                ok = r.insert(APPS, v) != null;
            }
            App.log(c, "Zahl am Symbol " + n + (ok ? ": angenommen" : ": nicht angenommen"));
        } catch (RuntimeException e) {
            App.log(c, "Zahl am Symbol " + n + " abgelehnt: " + e);
        }
    }
}
