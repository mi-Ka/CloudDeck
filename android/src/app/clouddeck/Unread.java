package app.clouddeck;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import java.io.IOException;

/** Ersatz, wenn Android den Push-Dienst gerade nicht laufen laesst: sieht alle 15 Minuten nach neuen Mails. */
public class Unread extends JobService {
    static final int ID = 1;
    private volatile boolean stopped;

    static String label(int n) { return n > 99 ? "99+" : String.valueOf(n); }

    /** Android erlaubt fuer Hintergrundpruefungen hoechstens alle 15 Minuten. */
    static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js.getPendingJob(ID) != null) return;
        js.schedule(new JobInfo.Builder(ID, new ComponentName(c, Unread.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60000L).setPersisted(true).build());
    }

    static void cancel(Context c) { c.getSystemService(JobScheduler.class).cancel(ID); }

    @Override
    public boolean onStartJob(JobParameters params) {
        stopped = false;
        Net.Account a = Store.load(this);
        if (a == null || !Push.wanted(this)) return false;
        if (Push.active()) { Push.poke(); return false; }
        Push.start(this);
        new Thread(() -> {
            Net net = new Net(a);
            boolean retry = false;
            try {
                Push.check(this, net);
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
