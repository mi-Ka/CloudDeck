package app.clouddeck;

import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Befehle der lokalen Oberflaeche (assets, Quelle: ui/). Nur in der lokalen WebView angemeldet, nie bei Webseiten. */
class Bridge {
    private final MainActivity app;
    private final ExecutorService pool = Executors.newFixedThreadPool(8);
    private volatile Net.Account account;
    private volatile Net net;
    private volatile boolean polling;
    /** Mail, deren Benachrichtigung angetippt wurde. */
    volatile long wanted;
    /** Oder: auf der iCloud-Startseite angetippte Mail, siehe ui/icloud.js. */
    volatile String wantedText;
    /** Ansicht, in der gleich etwas Neues angelegt werden soll. */
    volatile String create;

    Bridge(MainActivity app) {
        this.app = app;
        use(Store.load(app));
    }

    private void use(Net.Account a) {
        Net old = net;
        if (old != null) pool.execute(old::close);
        account = a;
        net = a == null ? null : new Net(a);
        if (a == null) Unread.cancel(app); else Unread.schedule(app);
    }

    void forget() {
        Store.clear(app);
        Push.stop(app);
        Push.forget(app);
        use(null);
        Store.clearStand(app);
        app.showUnread(0);
    }

    void poll() {
        Net n = net;
        if (n == null || polling) return;
        polling = true;
        pool.execute(() -> {
            try {
                int c = n.unseen();
                if (n == net) app.showUnread(c);
            } catch (IOException e) {
                // offline: letzte Zahl stehen lassen
            } finally {
                polling = false;
            }
        });
    }

    void close() {
        Net n = net;
        if (n != null) pool.execute(n::close);
        pool.shutdown();
    }

    /** Sind die Dienste mit iCloud-Anmeldung eingeblendet? */
    @JavascriptInterface
    public boolean online() { return MainActivity.onlineShown(app); }

    @JavascriptInterface
    public void post(String message) {
        pool.execute(() -> {
            JSONObject reply = new JSONObject();
            try {
                JSONObject m = new JSONObject(message);
                reply.put("id", m.getInt("id"));
                try {
                    Object r = run(m.getString("op"), m.getJSONObject("args"));
                    reply.put("result", r == null ? JSONObject.NULL : r).put("ok", true);
                } catch (Exception e) {
                    boolean server = e instanceof Net.LoginException || e instanceof Net.ServerException || !(e instanceof IOException);
                    reply.put("ok", false).put("login", e instanceof Net.LoginException)
                            .put("error", server ? String.valueOf(e.getMessage()) : "Keine Verbindung zu iCloud: " + e.getMessage());
                }
            } catch (JSONException e) {
                return;
            }
            app.reply(reply.toString());
        });
    }

    private static byte[] bytes(JSONObject a, String key) { return a.isNull(key) ? null : Base64.getDecoder().decode(a.optString(key)); }

    private static String clean(JSONObject a, String key) throws JSONException { return a.getString(key).replaceAll("[\\r\\n]", "").trim(); }

    private Object run(String op, JSONObject a) throws Exception {
        switch (op) {
            case "account":
                Net.Account acc = account;
                return acc == null ? null : new JSONObject().put("appleId", acc.appleId).put("mail", acc.mail).put("name", acc.name);
            case "login": {
                Net.Account neu = new Net.Account(clean(a, "appleId"), clean(a, "mail"), clean(a, "name"), clean(a, "password"));
                Net test = new Net(neu);
                try { test.imap("INBOX", "NOOP", null); } finally { test.close(); }
                Store.save(app, neu);
                use(neu);
                Store.clearStand(app);
                Push.stop(app);
                Push.forget(app);
                app.askForNotifications();
                app.runOnUiThread(app::startPush);
                poll();
                return true;
            }
            case "logout": forget(); return true;
            case "wanted": { long uid = wanted; String text = wantedText; wanted = 0; wantedText = null; if (uid == 0 && text != null) return text; return uid; }
            case "create": { boolean now = a.getString("view").equals(create); if (now) create = null; return now; }
            case "push": return push(a);
            case "web": app.openOnWeb(a.getString("service")); return true;
            case "map": app.openMap(a.getString("query")); return true;
            case "open": open(Uri.parse(a.getString("url"))); return true;
            case "save": save(a.getString("name"), a.optString("type"), bytes(a, "data")); return true;
        }
        if (op.equals("stand")) {
            // Gemerkter Stand der Ansichten; gehoert immer zum angemeldeten Konto.
            Net.Account mine = account;
            if (mine == null || !mine.mail.equals(a.getString("mail"))) return null;
            String key = a.getString("key");
            if (!a.has("text")) return Store.loadStand(app, key);
            Store.saveStand(app, key, a.getString("text"), () -> account == mine);
            return true;
        }
        Net n = net;
        if (n == null) throw new Net.LoginException("Bitte zuerst verbinden.");
        switch (op) {
            case "badge": { int c = n.unseen(); if (n == net) app.showUnread(c); return c; }
            case "imap": return Base64.getEncoder().encodeToString(n.imap(a.getString("folder"), a.getString("cmd"), bytes(a, "literal")));
            case "smtp": {
                JSONArray list = a.getJSONArray("to");
                List<String> to = new ArrayList<>();
                for (int i = 0; i < list.length(); i++) to.add(list.getString(i));
                n.smtp(a.getString("from"), to, bytes(a, "data"));
                return true;
            }
            case "http": {
                JSONObject h = a.getJSONObject("headers");
                Map<String, String> headers = new HashMap<>();
                for (Iterator<String> i = h.keys(); i.hasNext(); ) { String k = i.next(); headers.put(k, h.getString(k)); }
                Net.HttpResult r = n.http(a.getString("method"), a.getString("url"), headers, bytes(a, "body"));
                return new JSONObject().put("status", r.status).put("location", r.location).put("etag", r.etag)
                        .put("body", Base64.getEncoder().encodeToString(r.body));
            }
        }
        throw new IllegalArgumentException("Unbekannter Befehl");
    }

    private JSONObject push(JSONObject a) throws JSONException {
        android.content.SharedPreferences p = Store.prefs(app);
        if (a.has("lock")) p.edit().putBoolean("push-sperre", a.getBoolean("lock")).apply();
        if (a.has("on")) {
            p.edit().putBoolean("push", a.getBoolean("on")).apply();
            if (a.getBoolean("on")) { app.askForNotifications(); app.runOnUiThread(app::startPush); } else Push.stop(app);
        }
        if (a.has("battery")) app.runOnUiThread(app::askForBattery);
        if (a.has("hint")) app.runOnUiThread(() -> Push.hintSettings(app));
        if (a.has("count")) { p.edit().putBoolean("zahl", a.getBoolean("count")).apply(); Unread.again(app); }
        if (a.has("test")) Push.test(app);
        if (a.has("copy")) app.getSystemService(android.content.ClipboardManager.class).setPrimaryClip(android.content.ClipData.newPlainText("CloudDeck", App.report(app)));
        if (a.has("allow")) app.runOnUiThread(() -> Push.allow(app));
        return new JSONObject().put("report", App.report(app)).put("crashed", App.crashed(app)).put("count", Unread.counting(app)).put("allowed", Push.allowed(app)).put("live", Push.active()).put("checked", Push.checked(app)).put("error", Push.error(app)).put("hint", Push.hintShown(app)).put("on", Push.wanted(app)).put("lock", p.getBoolean("push-sperre", true)).put("battery", app.unrestricted());
    }

    private void open(Uri uri) {
        String s = String.valueOf(uri.getScheme());
        if (!s.equals("https") && !s.equals("http") && !s.equals("mailto") && !s.equals("tel")) return;
        try {
            app.startActivity(new Intent(s.equals("tel") ? Intent.ACTION_DIAL : Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            throw new IllegalStateException("Keine App zum Öffnen gefunden");
        }
    }

    private void save(String name, String type, byte[] data) throws IOException {
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_"));
        if (type.contains("/")) v.put(MediaStore.MediaColumns.MIME_TYPE, type);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        Uri target = app.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        if (target == null) throw new IllegalStateException("Speichern in „Downloads“ nicht möglich");
        try (OutputStream o = app.getContentResolver().openOutputStream(target)) { o.write(data); }
    }
}
