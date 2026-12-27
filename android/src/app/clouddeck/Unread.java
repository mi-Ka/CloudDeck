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
import android.service.notification.StatusBarNotification;
import java.io.IOException;

/** Auf Wunsch die Zahl der ungelesenen Mails als stiller Dauerhinweis (sonst steht dort nur der Dienst) und eine Pruefung alle 15 Minuten als Reserve. */
public class Unread extends JobService {
    static final int ID = 1;
    static final String CHANNEL = "mails";
    /** Zeigt Android die Zahl in diesem Prozess schon an? Weggewischt soll sie erst wiederkommen, wenn sie sich aendert. */
    private static volatile int posted = -1;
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

    static boolean counting(Context c) { return Store.prefs(c).getBoolean("zahl", false); }
    static int last(Context c) { return Store.prefs(c).getInt("ungelesen", 0); }

    static void show(Context c, int n) {
        Store.prefs(c).edit().putInt("ungelesen", n).apply();
        int now = counting(c) ? n : 0;
        if (now != posted) {
            posted = now;
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (now == 0 && !Push.active()) nm.cancel(ID); else nm.notify(ID, build(c));
        }
        badge(c);
    }

    /** Am App-Symbol soll die Zahl aller ungelesenen Mails stehen. Android addiert dort die Zahlen der sichtbaren Meldungen: Eine traegt den Rest. */
    static void badge(Context c) { badge(c, 0, null); }

    /** coming: gleich folgende Meldungen; open: noch ungelesene (null: alle). Liefert die Zahl fuer die neueste der folgenden, die uebrigen tragen 1. */
    static synchronized int badge(Context c, int coming, java.util.Set<Integer> open) {
        int n = last(c);
        Badge.set(c, n);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        StatusBarNotification[] shown = nm.getActiveNotifications();
        StatusBarNotification hint = null, newest = null;
        int mails = coming;
        for (StatusBarNotification s : shown) {
            if (Push.TAG.equals(s.getTag())) { if (open != null && !open.contains(s.getId())) continue; mails++; if (newest == null || s.getId() > newest.getId()) newest = s; }
            else if (s.getTag() == null && s.getId() == ID) hint = s;
        }
        for (StatusBarNotification s : shown) {
            boolean mail = Push.TAG.equals(s.getTag()), isHint = hint != null && s.getId() == ID && s.getTag() == null;
            if (!mail && !isHint || mail && open != null && !open.contains(s.getId())) continue;
            int want = isHint ? Math.max(0, n - mails) : hint == null && coming == 0 && s.getId() == newest.getId() ? Math.max(1, n - mails + 1) : 1;
            Notification old = s.getNotification();
            if (old.number == want) continue;
            old.number = want;
            old.flags |= Notification.FLAG_ONLY_ALERT_ONCE; // still: nur die Zahl aendert sich
            nm.notify(s.getTag(), s.getId(), old);
        }
        return hint == null ? Math.max(1, n - mails + 1) : 1;
    }

    /** Neu anzeigen, z. B. weil der Hinweis des Dienstes mit ihm verschwunden ist. */
    static void again(Context c) { posted = -1; show(c, last(c)); }

    static NotificationChannel channel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Dauerhinweis", NotificationManager.IMPORTANCE_LOW);
        ch.setShowBadge(true);
        nm.createNotificationChannel(ch); // aendert nichts, was der Nutzer selbst eingestellt hat
        return nm.getNotificationChannel(CHANNEL);
    }

    /** Die Zahl, falls gewuenscht; laeuft der Push-Dienst, ist sie zugleich der Dauerhinweis, den Android dafuer verlangt. */
    static Notification build(Context c) {
        channel(c);
        int n = counting(c) ? last(c) : 0;
        Intent open = new Intent(c, MainActivity.class).putExtra("dienst", 0).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return new Notification.Builder(c, CHANNEL)
                .setSmallIcon(n == 0 ? Icon.createWithResource(c, R.drawable.ic_mail) : Icon.createWithBitmap(numberIcon(c, label(n))))
                .setContentTitle(n == 0 ? "Wartet auf neue E-Mails" : n == 1 ? "1 ungelesene E-Mail" : n + " ungelesene E-Mails")
                .setNumber(last(c)).setBadgeIconType(Notification.BADGE_ICON_SMALL).setOnlyAlertOnce(true).setShowWhen(false)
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
        boolean push = Push.wanted(this);
        if (a == null || !push && !counting(this)) return false;
        if (Push.active()) { Push.poke(); return false; }
        Push.start(this);
        new Thread(() -> {
            Net net = new Net(a);
            boolean retry = false;
            try {
                if (push) { App.log(this, "Reserve-Pruefung"); Push.check(this, net); } else show(this, net.unseen());
            } catch (Net.LoginException e) {
                // Passwort widerrufen: nicht weiter versuchen, die App fragt beim Oeffnen neu.
            } catch (IOException | RuntimeException | StackOverflowError e) {
                android.util.Log.w("CloudDeck", e);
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
