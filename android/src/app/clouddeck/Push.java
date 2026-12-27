package app.clouddeck;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Meldet neue Mails mit Vorschau. Haelt eine Verbindung zu Apples Mailserver offen und wartet dort auf Neuigkeiten (IMAP IDLE);
 * kennt der Server das nicht, wird jede Minute gefragt. Es ist kein fremder Dienst beteiligt.
 */
public class Push extends Service {
    private static final String CHANNEL = "eingang", WAITING = "dienst", TAG = "mail";
    private static final int MOST = 5, ID = 1;
    private static volatile Push running;
    private static PowerManager.WakeLock lock;
    private final Object bell = new Object();
    private volatile Net net;
    private volatile boolean stopped, poked;
    private Network network;
    private ConnectivityManager.NetworkCallback watcher;

    // ----- Schalter -----
    static boolean wanted(Context c) { return Store.prefs(c).getBoolean("push", true); }
    static boolean active() { return running != null; }

    /** Aus dem Hintergrund verbietet Android den Start manchmal; dann bleibt die Pruefung alle 15 Minuten. */
    static void start(Context c) {
        if (running != null || !wanted(c) || Store.load(c) == null) return;
        try { c.startForegroundService(new Intent(c, Push.class)); } catch (IllegalStateException e) { android.util.Log.w("CloudDeck", e); }
    }

    static void stop(Context c) { running = null; c.stopService(new Intent(c, Push.class)); }

    static void forget(Context c) {
        Store.prefs(c).edit().remove("push-folge").remove("push-letzte").apply();
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        for (StatusBarNotification n : nm.getActiveNotifications()) if (TAG.equals(n.getTag())) nm.cancel(TAG, n.getId());
    }

    // ----- Dienst -----
    @Override public IBinder onBind(Intent i) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        watcher = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) {
                boolean changed = !n.equals(network);
                network = n;
                Net old = net;
                // Nach einem Wechsel zwischen WLAN und Mobilfunk ist die alte Verbindung tot, ohne dass es jemand merkt.
                if (changed) { hold(Push.this); if (old != null) old.kill(); wake(); }
            }
        };
        cm.registerDefaultNetworkCallback(watcher);
        new Thread(this::loop, "push").start();
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        try { startForeground(ID, waiting()); tidy(this); } catch (IllegalStateException e) { stopSelf(); return START_NOT_STICKY; }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopped = true;
        if (running == this) running = null;
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(watcher);
        getSystemService(AlarmManager.class).cancel(alarm(this));
        Net n = net;
        wake();
        if (n != null) new Thread(n::kill).start();
        super.onDestroy();
    }

    /** Den Dauerhinweis verlangt Android fuer die offene Verbindung. Er nennt bewusst keine Zahl: Gemeldet werden nur neue Mails. */
    private Notification waiting() {
        channel(this);
        Intent open = new Intent(this, MainActivity.class).putExtra("dienst", 0).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return new Notification.Builder(this, WAITING).setSmallIcon(R.drawable.ic_mail).setColor(0xFF0062CC).setShowWhen(false)
                .setContentTitle("Wartet auf neue E-Mails")
                .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build();
    }

    private static NotificationChannel channel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(WAITING, "Dauerhinweis (kann aus)", NotificationManager.IMPORTANCE_LOW);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch); // aendert nichts, was der Nutzer selbst eingestellt hat
        return nm.getNotificationChannel(WAITING);
    }

    static boolean hintShown(Context c) { return channel(c).getImportance() != NotificationManager.IMPORTANCE_NONE; }

    /** Ausblenden darf den Hinweis nur der Nutzer selbst, in den Einstellungen von Android. */
    static void hintSettings(Context c) {
        c.startActivity(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, WAITING));
    }

    /** Bis Version 1.7 stand hier dauerhaft die Zahl der ungelesenen Mails. */
    static void tidy(Context c) {
        try { c.getSystemService(NotificationManager.class).deleteNotificationChannel("mails"); } catch (SecurityException e) { android.util.Log.w("CloudDeck", e); }
    }

    private void wake() { synchronized (bell) { poked = true; bell.notifyAll(); } }

    /** Sofort nachsehen, z. B. nach dem Wecker oder wenn die App geschlossen wurde. */
    static void poke() {
        Push p = running;
        if (p == null) return;
        p.wake();
        Net n = p.net;
        if (n == null) return;
        new Thread(() -> {
            int turn = n.poke();
            if (turn == 0) return;
            SystemClock.sleep(30000);
            if (n.idling(turn)) n.kill(); // keine Antwort: Verbindung ist tot
        }).start();
    }

    private void loop() {
        long pause = 5000;
        boolean idle = false;
        Net.Account account = Store.load(this);
        if (account == null) { stopSelf(); return; }
        while (!stopped) {
            Net n = net;
            poked = false;
            long wait = 60000;
            try {
                if (n == null) { net = n = new Net(account) { @Override protected void awake() { hold(Push.this); } }; idle = n.canIdle(); }
                check(this, n);
                pause = 5000;
                if (poked) continue;
                if (idle) {
                    ring(15 * 60000L);
                    release();
                    n.idle();
                    hold(this);
                    continue;
                }
            } catch (Net.LoginException e) {
                drop(n);
                wait = 30 * 60000L; // Passwort widerrufen oder Apple gestoert: nicht dauernd anklopfen
            } catch (IOException | RuntimeException e) {
                drop(n);
                wait = pause;
                pause = Math.min(pause * 2, 15 * 60000L);
            }
            if (stopped) break;
            ring(wait);
            release();
            synchronized (bell) {
                try { if (!poked) bell.wait(wait); } catch (InterruptedException e) { break; }
            }
            hold(this);
        }
        drop(net);
        release();
    }

    private void drop(Net n) { if (n != null) n.kill(); net = null; }

    // ----- Wecker: ein schlafendes Geraet laesst Wartezeiten sonst nicht ablaufen -----
    private static PendingIntent alarm(Context c) { return PendingIntent.getBroadcast(c, 0, new Intent(c, Start.class).setAction("wecker"), PendingIntent.FLAG_IMMUTABLE); }

    private void ring(long in) {
        AlarmManager am = getSystemService(AlarmManager.class);
        long at = SystemClock.elapsedRealtime() + in;
        try {
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) { am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, alarm(this)); return; }
        } catch (SecurityException e) { android.util.Log.w("CloudDeck", e); }
        am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, alarm(this));
    }

    private static synchronized void hold(Context c) {
        if (lock == null) {
            lock = c.getApplicationContext().getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CloudDeck:mail");
            lock.setReferenceCounted(false);
        }
        lock.acquire(60000);
    }

    private static synchronized void release() { if (lock != null && lock.isHeld()) lock.release(); }

    /** Nach Neustart, nach einem Update und beim Wecker. */
    public static class Start extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            hold(c);
            if (running != null) poke(); else start(c);
        }
    }

    // ----- Nachsehen und melden -----
    static synchronized void check(Context c, Net net) throws IOException {
        SharedPreferences p = Store.prefs(c);
        Net.News news = net.news(p.getLong("push-folge", -1), p.getLong("push-letzte", 0));
        Set<Integer> ids = new HashSet<>();
        for (long u : news.open) ids.add((int) u);
        StringBuilder fresh = new StringBuilder();
        for (long u : news.fresh.subList(0, Math.min(MOST, news.fresh.size()))) fresh.append(fresh.length() == 0 ? "" : ",").append(u);
        List<Preview> mails = fresh.length() == 0 || MainActivity.visible ? java.util.Collections.emptyList()
                : Preview.parse(net.imap("INBOX", "UID FETCH " + fresh + " " + Preview.WHAT, null));
        p.edit().putLong("push-folge", net.validity).putLong("push-letzte", news.last).apply();
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        for (Preview m : mails) notify(c, nm, m);
        // Anderswo gelesene oder geloeschte Mails: Meldung zuruecknehmen.
        for (StatusBarNotification s : nm.getActiveNotifications()) if (TAG.equals(s.getTag()) && !ids.contains(s.getId())) nm.cancel(TAG, s.getId());
    }

    private static void notify(Context c, NotificationManager nm, Preview m) {
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Eingehende E-Mails mit Vorschau", NotificationManager.IMPORTANCE_HIGH));
        String subject = m.subject.isEmpty() ? "Kein Betreff" : m.subject, from = m.from.isEmpty() ? "Unbekannt" : m.from;
        Intent open = new Intent(c, MainActivity.class).putExtra("dienst", 0).putExtra("uid", m.uid).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Notification.Builder b = new Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_mail).setColor(0xFF0062CC).setAutoCancel(true)
                .setCategory(Notification.CATEGORY_EMAIL)
                .setContentIntent(PendingIntent.getActivity(c, (int) m.uid, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        Notification hidden = b.setContentTitle("Neue E-Mail").setContentText("iCloud Mail").build();
        b.setContentTitle(from).setContentText(subject).setPublicVersion(hidden)
                .setVisibility(Store.prefs(c).getBoolean("push-sperre", true) ? Notification.VISIBILITY_PRIVATE : Notification.VISIBILITY_SECRET)
                .setStyle(new Notification.BigTextStyle().bigText(m.text.isEmpty() ? subject : subject + "\n" + m.text));
        nm.notify(TAG, (int) m.uid, b.build());
    }
}
