package app.clouddeck;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.Icon;
import java.io.IOException;

/** Prueft im Hintergrund auf neue Mails und zeigt die Zahl in der Statusleiste und am App-Symbol. */
public class Unread extends JobService {
    static final int ID = 1;
    static volatile int last;
    private static final String CHANNEL = "mails";
    private volatile boolean stopped;

    static String label(int n) { return n > 99 ? "99+" : String.valueOf(n); }

    /** Android erlaubt fuer Hintergrundpruefungen hoechstens alle 15 Minuten. */
    static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js.getPendingJob(ID) != null) return;
        js.schedule(new JobInfo.Builder(ID, new ComponentName(c, Unread.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60000L).setPersisted(true).build());
    }

    static void cancel(Context c) {
        c.getSystemService(JobScheduler.class).cancel(ID);
        show(c, 0);
    }

    static void show(Context c, int n) {
        last = n;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (n == 0 && !Push.active()) nm.cancel(ID); else nm.notify(ID, build(c, n));
    }

    /** Die Zahl; laeuft Push, ist sie zugleich der von Android verlangte Dauerhinweis. */
    static Notification build(Context c, int n) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Anzahl ungelesener E-Mails", NotificationManager.IMPORTANCE_LOW);
        ch.setShowBadge(true);
        nm.createNotificationChannel(ch);
        Intent open = new Intent(c, MainActivity.class).putExtra("dienst", 0).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return new Notification.Builder(c, CHANNEL)
                .setSmallIcon(n == 0 ? Icon.createWithResource(c, R.drawable.ic_mail) : Icon.createWithBitmap(numberIcon(c, label(n))))
                .setContentTitle(n == 0 ? "Keine neuen E-Mails" : n == 1 ? "1 neue E-Mail" : n + " neue E-Mails").setContentText("iCloud Mail").setOngoing(Push.active())
                .setNumber(n).setBadgeIconType(Notification.BADGE_ICON_SMALL).setOnlyAlertOnce(true).setShowWhen(false)
                .setColor(0xFF0062CC).setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
                .build();
    }

    /** Statusleisten-Symbole sind einfarbig: Die Zahl selbst ist das Symbol. */
    private static Bitmap numberIcon(Context c, String text) {
        int size = Math.round(24 * c.getResources().getDisplayMetrics().density);
        Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.WHITE);
        p.setTypeface(Typeface.DEFAULT_BOLD);
        p.setTextAlign(Paint.Align.CENTER);
        p.setTextSize(100);
        Rect r = new Rect();
        p.getTextBounds(text, 0, text.length(), r);
        p.setTextSize(100f * Math.min(size * 0.96f / r.width(), size * 0.8f / r.height()));
        p.getTextBounds(text, 0, text.length(), r);
        new Canvas(b).drawText(text, size / 2f, size / 2f - r.exactCenterY(), p);
        return b;
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        stopped = false;
        Net.Account a = Store.load(this);
        if (a == null) return false;
        if (Push.active()) { Push.poke(); return false; }
        Push.start(this);
        new Thread(() -> {
            Net net = new Net(a);
            boolean retry = false;
            try {
                if (Push.wanted(this)) Push.check(this, net);
                else { int n = net.unseen(); if (!stopped) show(this, n); }
            } catch (Net.LoginException e) {
                // Passwort widerrufen: nicht weiter versuchen, die App fragt beim Oeffnen neu.
            } catch (IOException e) {
                retry = true;
            } finally {
                net.close();
            }
            if (!stopped) jobFinished(params, retry);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { stopped = true; return true; }
}
