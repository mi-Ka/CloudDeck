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
    static final String CHANNEL = "eingang", TAG = "mail";
    private static final int MOST = 20;
    /** So oft wird spaetestens nachgesehen; oefter weckt Android ein ruhendes Geraet ohnehin nicht. Mobilfunk trennt stille Verbindungen unbemerkt. */
    private static final long REST = 9 * 60000L;
    private static volatile Push running;
    private static volatile boolean starting;
    /** Eigene Sperre: check() haelt die der Klasse, solange der Server antwortet; darauf darf der Hauptthread nie warten. */
    private static final Object AWAKE = new Object();
    private static PowerManager.WakeLock lock;
    private final Object bell = new Object();
    private volatile Net net;
    private volatile boolean stopped, poked;
    private boolean shown;
    private Network network;
    private ConnectivityManager.NetworkCallback watcher;

    // ----- Schalter -----
    static boolean wanted(Context c) { return Store.prefs(c).getBoolean("push", true); }
    static boolean active() { return running != null; }

    /** Aus dem Hintergrund verbietet Android den Start manchmal (false); dann prueft der Wecker selbst, siehe Start. */
    static boolean start(Context c) {
        if (running != null || !wanted(c) || !Store.has(c)) return true;
        if (!MainActivity.visible && (App.unstable(c) || App.recent(c, "push-verweigert"))) return false;
        try {
            starting = true;
            c.startForegroundService(new Intent(c, Push.class));
            return true;
        } catch (IllegalStateException | SecurityException e) {
            starting = false;
            App.log(c, "Dienststart verboten: " + e);
            return false;
        }
    }

    static void stop(Context c) {
        running = null;
        c.getSystemService(AlarmManager.class).cancel(alarm(c));
        // Beendet man einen Dienst, bevor er sich angemeldet hat, laesst Android die App abstuerzen. Dann beendet er sich gleich selbst.
        if (!starting) c.stopService(new Intent(c, Push.class));
    }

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
        // Als Allererstes: Meldet sich der Dienst nicht binnen Sekunden an, laesst Android die App abstuerzen.
        try { startForeground(Unread.ID, Unread.build(this)); shown = true; } catch (RuntimeException e) {
            // Dann ganz ohne Dienst: Der Wecker sieht selbst nach, siehe Start.
            Store.prefs(this).edit().putLong("push-verweigert", System.currentTimeMillis()).apply();
            App.log(this, "Dienst verweigert: " + e);
        }
        starting = false;
        if (!shown || !wanted(this) || !Store.has(this)) { stopSelf(); return; }
        running = this;
        Store.prefs(this).edit().remove("push-verweigert").apply();
        App.log(this, "Dienst laeuft");
        tidy(this);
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
        if (watcher == null) return START_NOT_STICKY; // onDestroy stellt den Wecker
        try { startForeground(Unread.ID, Unread.build(this)); } catch (RuntimeException e) { android.util.Log.w("CloudDeck", e); } // Android erwartet das nach jedem Start
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopped = true;
        if (running == this) running = null;
        App.log(this, "Dienst beendet");
        if (watcher != null) getSystemService(ConnectivityManager.class).unregisterNetworkCallback(watcher);
        // Beendet Android den Dienst, holt ihn der Wecker zurueck.
        if (wanted(this) && Store.has(this)) ring(this, 60000); else getSystemService(AlarmManager.class).cancel(alarm(this));
        Net n = net;
        wake();
        if (n != null) new Thread(n::kill).start();
        super.onDestroy();
        Unread.again(this);
    }

    static boolean hintShown(Context c) { return Unread.channel(c).getImportance() != NotificationManager.IMPORTANCE_NONE; }

    /** Ausblenden darf den Hinweis nur der Nutzer selbst, in den Einstellungen von Android. */
    static void hintSettings(Context c) {
        c.startActivity(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, Unread.CHANNEL));
    }

    /** Eigener Kanal des Dauerhinweises in 1.8 bis 1.10. */
    static void tidy(Context c) {
        try { c.getSystemService(NotificationManager.class).deleteNotificationChannel("dienst"); } catch (SecurityException e) { android.util.Log.w("CloudDeck", e); }
    }

    private void wake() { synchronized (bell) { poked = true; bell.notifyAll(); } }

    /** Die App geht zu: Gelesenes abgleichen; laeuft kein Dienst, uebernimmt der Wecker. */
    static void leave(Context c) { if (running != null) poke(); else if (wanted(c) && Store.has(c)) ring(c, 60000); }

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
                if (poked || n.arrivals) continue;
                if (idle) {
                    ring(this, REST);
                    release();
                    n.idle();
                    hold(this);
                    continue;
                }
            } catch (Net.LoginException e) {
                trouble(this, e);
                drop(n);
                wait = 30 * 60000L; // Passwort widerrufen oder Apple gestoert: nicht dauernd anklopfen
            } catch (IOException | RuntimeException | StackOverflowError e) {
                if (!stopped) trouble(this, e);
                drop(n);
                wait = pause;
                pause = Math.min(pause * 2, 15 * 60000L);
            }
            if (stopped) break;
            ring(this, wait);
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

    private static void ring(Context c, long in) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        long at = SystemClock.elapsedRealtime() + in;
        try {
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) { am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, alarm(c)); return; }
        } catch (SecurityException e) { android.util.Log.w("CloudDeck", e); }
        am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, alarm(c));
    }

    private static void hold(Context c) { synchronized (AWAKE) {
        if (lock == null) {
            lock = c.getApplicationContext().getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CloudDeck:mail");
            lock.setReferenceCounted(false);
        }
        lock.acquire(60000);
    } }

    private static void release() { synchronized (AWAKE) { if (lock != null && lock.isHeld()) lock.release(); } }

    /** Nach Neustart, nach einem Update und beim Wecker. */
    public static class Start extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            hold(c);
            if (running != null) { poke(); return; }
            if (start(c)) return;
            // Der Dienst darf gerade nicht laufen: einmal selbst nachsehen und den naechsten Wecker stellen.
            App.log(c, "Wecker prueft ohne Dienst");
            ring(c, REST);
            Net.Account a = Store.load(c);
            if (a == null) { App.log(c, "Zugangsdaten gesperrt"); return; }
            PendingResult done = goAsync();
            new Thread(() -> {
                Net net = new Net(a);
                Thread late = new Thread(() -> { SystemClock.sleep(25000); net.kill(); }); // nach 60 Sekunden bricht Android ab
                late.setDaemon(true);
                late.start();
                try { check(c, net); } catch (IOException | RuntimeException | StackOverflowError e) { trouble(c, e); } finally { net.kill(); done.finish(); }
            }).start();
        }
    }

    // ----- Zustand fuer die Einstellungen -----
    private static void trouble(Context c, Throwable e) {
        StackTraceElement[] at = e.getStackTrace();
        App.log(c, "Fehler: " + e + (at.length == 0 ? "" : " bei " + at[0] + (at.length < 2 ? "" : ", " + at[1])));
        Store.prefs(c).edit().putString("push-fehler", e instanceof Net.LoginException ? "Apple hat die Anmeldung abgelehnt" : e instanceof IOException ? "keine Verbindung" : String.valueOf(e)).apply();
    }

    static long checked(Context c) { return Store.prefs(c).getLong("push-geprueft", 0); }
    static String error(Context c) { return Store.prefs(c).getString("push-fehler", ""); }

    /** Sind die Meldungen in den Einstellungen von Android erlaubt? */
    static boolean allowed(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = nm.getNotificationChannel(CHANNEL);
        return nm.areNotificationsEnabled() && (ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    static void allow(Context c) { c.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName())); }

    // ----- Nachsehen und melden -----
    static synchronized void check(Context c, Net net) throws IOException {
        SharedPreferences p = Store.prefs(c);
        Net.News news = net.news(p.getLong("push-folge", -1), p.getLong("push-letzte", 0));
        Set<Integer> ids = new HashSet<>();
        for (long u : news.open) ids.add((int) u);
        List<Long> tell = MainActivity.visible ? java.util.Collections.emptyList() : news.fresh.subList(0, Math.min(MOST, news.fresh.size()));
        StringBuilder fresh = new StringBuilder();
        for (long u : tell) fresh.append(fresh.length() == 0 ? "" : ",").append(u);
        List<Preview> mails = tell.isEmpty() ? java.util.Collections.emptyList()
                : Preview.all(net.imap("INBOX", "UID FETCH " + fresh + " " + Preview.WHAT, null), tell);
        p.edit().putLong("push-folge", net.validity).putLong("push-letzte", news.last)
                .putLong("push-geprueft", System.currentTimeMillis()).remove("push-fehler").apply();
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        Unread.show(c, news.open.size());
        int told = 0, number = Unread.badge(c, mails.size(), ids);
        if (!mails.isEmpty()) mails.get(0).number = number; // die neueste steht vorn
        for (Preview m : mails) try { notify(c, nm, m, TAG); told++; } catch (RuntimeException | StackOverflowError e) { trouble(c, e); } // die uebrigen trotzdem melden
        App.log(c, "Geprueft: " + news.open.size() + " ungelesen, " + news.fresh.size() + " neu, " + told + " gemeldet" + (MainActivity.visible ? " (App offen)" : "") + ", bis " + news.last);
        // Anderswo gelesene oder geloeschte Mails: Meldung zuruecknehmen.
        for (StatusBarNotification s : nm.getActiveNotifications()) if (TAG.equals(s.getTag()) && !ids.contains(s.getId())) nm.cancel(TAG, s.getId());
    }

    /** Zeigt auf demselben Weg wie bei einer neuen Mail eine Meldung an. */
    static void test(Context c) {
        Preview m = new Preview();
        m.from = "CloudDeck";
        m.subject = "Testmeldung";
        m.text = "So sieht eine neue E-Mail aus.";
        notify(c, c.getSystemService(NotificationManager.class), m, "test");
    }

    private static void notify(Context c, NotificationManager nm, Preview m, String tag) {
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Eingehende E-Mails mit Vorschau", NotificationManager.IMPORTANCE_HIGH));
        String subject = m.subject.isEmpty() ? "Kein Betreff" : m.subject, from = m.from.isEmpty() ? "Unbekannt" : m.from;
        // Eigener Builder: build() liefert immer dasselbe Objekt. Aus einem gemeinsamen entstuende eine Meldung, die sich selbst enthaelt.
        Notification hidden = blank(c, m).setContentTitle("Neue E-Mail").setContentText("iCloud Mail").build();
        if (m.from.isEmpty() && m.subject.isEmpty()) { nm.notify(tag, (int) m.uid, hidden); return; }
        Notification full = blank(c, m).setContentTitle(from).setContentText(subject).setPublicVersion(hidden)
                .setVisibility(Store.prefs(c).getBoolean("push-sperre", true) ? Notification.VISIBILITY_PRIVATE : Notification.VISIBILITY_SECRET)
                .setStyle(new Notification.BigTextStyle().bigText(m.text.isEmpty() ? subject : subject + "\n" + m.text)).build();
        try { nm.notify(tag, (int) m.uid, full); } catch (RuntimeException | StackOverflowError e) {
            App.log(c, "Meldung mit Vorschau abgelehnt: " + e);
            nm.notify(tag, (int) m.uid, blank(c, m).setContentTitle("Neue E-Mail").setContentText("iCloud Mail").build());
        }
    }

    private static Notification.Builder blank(Context c, Preview m) {
        Intent open = new Intent(c, MainActivity.class).putExtra("dienst", 0).putExtra("uid", m.uid).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return new Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_mail).setColor(0xFF0062CC).setAutoCancel(true)
                .setNumber(m.number).setCategory(Notification.CATEGORY_EMAIL)
                .setContentIntent(PendingIntent.getActivity(c, (int) m.uid, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    }
}
