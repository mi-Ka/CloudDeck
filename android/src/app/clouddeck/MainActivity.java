package app.clouddeck;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import org.json.JSONArray;
import org.json.JSONException;

/** Zeigt das originale iCloud.com; Cookies bleiben dauerhaft im privaten App-Speicher. */
public class MainActivity extends Activity {
    private static final int PICK_FILE = 1, LOCATE = 3;
    private static final String[] NAMES = {"Mail", "Kalender", "Kontakte", "Fotos", "Drive", "Notizen",
            "Erinnerungen", "Wo ist?", "Pages", "Numbers", "Keynote", "Startseite", "Karten"};
    private static final String[] PATHS = {"mail/", "calendar/", "contacts/", "photos/", "iclouddrive/", "notes/",
            "reminders/", "find/", "pages/", "numbers/", "keynote/", "", ""};
    private static final int HOME = 11, MAPS = 12; // die Nummern sind gespeichert: Neues nur hinten anfuegen
    /** Die ersten drei laufen in der eigenen Oberflaeche mit App-Passwort. */
    private static final String[] LOCAL = {"mail", "calendar", "contacts"};
    private static final String ORIGIN = "https://clouddeck.example/";
    private static final String WEB = "https://www.icloud.com/";
    /** Apples Karten im Web: ohne Anmeldung und ohne API-Schluessel. */
    private static final String MAPS_WEB = "https://maps.apple.com/";
    private static final int[] ICONS = {R.drawable.ic_mail, R.drawable.ic_kalender, R.drawable.ic_kontakte, R.drawable.ic_fotos};
    private static final String[] OWN_HOSTS = {"icloud.com", "apple.com", "icloud-content.com", "icloud.com.cn", "apple.com.cn"};

    private final LinearLayout[] tabs = new LinearLayout[ICONS.length + 1];
    static volatile boolean visible;
    private WebView web, local;
    private TextView count;
    private Bridge bridge;
    private boolean localLoaded, returning;
    /** Dienst, der ausdruecklich online laufen darf (Zahnrad > „Auf iCloud.com öffnen“). */
    private String online;
    private final Handler timer = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override public void run() { bridge.poll(); timer.postDelayed(this, 60000); }
    };
    private ValueCallback<Uri[]> fileCallback;
    /** Karten wartet auf die Freigabe des Standorts. */
    private GeolocationPermissions.Callback located;
    private String locatedFor;
    private boolean locate;
    private boolean dark;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Push.tidy(this);
        dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int bar = dark ? 0xFF1C1C1E : 0xFFF2F2F7;
        getWindow().setStatusBarColor(bar);
        getWindow().setNavigationBarColor(bar);
        if (!dark) getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(bar);
        FrameLayout pages = new FrameLayout(this);
        Store.dropOldStand(this);
        web = new WebView(this);
        local = new WebView(this);
        local.setBackgroundColor(bar);
        pages.addView(web);
        pages.addView(local);
        root.addView(pages, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        LinearLayout nav = new LinearLayout(this);
        for (int i = 0; i < tabs.length; i++) {
            final int index = i;
            boolean more = i == ICONS.length;
            tabs[i] = tab(more ? "Mehr" : NAMES[i], more ? R.drawable.ic_mehr : ICONS[i]);
            tabs[i].setOnClickListener(v -> { if (more) showMore(v); else open(index == ICONS.length - 1 ? lastTab() : index); });
            nav.addView(tabs[i], new LinearLayout.LayoutParams(0, dp(56), 1));
        }
        nameLastTab();
        root.addView(nav);
        setContentView(root);

        bridge = new Bridge(this);
        setUpWeb();
        setUpLocal();
        Update.schedule(this);
        if (!Store.prefs(this).getBoolean("updates-gefragt", false)) {
            Store.prefs(this).edit().putBoolean("updates-gefragt", true).apply();
            offerUpdates();
        }
        if (state == null) bridge.wanted = getIntent().getLongExtra("uid", 0);
        open(getIntent().getIntExtra("dienst", Store.prefs(this).getInt("dienst", 0)));
    }

    private final WebChromeClient chooser = new WebChromeClient() {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try {
                startActivityForResult(pick, PICK_FILE);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
            return true;
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            Uri from = Uri.parse(origin);
            if (!"https".equals(from.getScheme()) || !"maps.apple.com".equals(from.getHost())) { callback.invoke(origin, false, false); return; }
            if (mayLocate()) { callback.invoke(origin, true, false); return; }
            if (located != null) located.invoke(origin, false, false);
            located = callback;
            locatedFor = origin;
            requestPermissions(new String[]{"android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION"}, LOCATE);
        }

        @Override
        public void onGeolocationPermissionsHidePrompt() { located = null; }
    };

    private boolean mayLocate() {
        return checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission("android.permission.ACCESS_COARSE_LOCATION") == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        super.onRequestPermissionsResult(request, names, results);
        if (request != LOCATE) return;
        boolean ok = mayLocate();
        Store.prefs(this).edit().putBoolean("standort-gefragt", true).apply();
        if (located != null) located.invoke(locatedFor, ok, false);
        located = null;
        if (!ok) toast("Ohne Standort zeigt Karten nicht, wo du bist. Erlauben: Android-Einstellungen > Apps > CloudDeck > Berechtigungen > Standort.");
    }

    private void setUpWeb() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // Gleiche Engine wie Chrome; nur die WebView-Kennung entfernen, damit iCloud die normale Seite liefert.
        s.setUserAgentString(s.getUserAgentString().replace("; wv)", ")").replaceFirst(" Version/\\d+\\.\\d+", ""));
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        // Apples Anmeldung laeuft in einem eingebetteten Rahmen von apple.com.
        cookies.setAcceptThirdPartyCookies(web, true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                int own = request.isForMainFrame() ? localIndex(uri) : -1;
                if (own >= 0) {
                    openLocal(own);
                    return true;
                }
                // Ein Ort, den eine iCloud-Seite verlinkt, geht zur Navigation an die Karten-App. Innerhalb von „Karten“ bleibt alles in der App.
                String place = request.isForMainFrame() && request.hasGesture() && !MapLink.isMap(String.valueOf(view.getUrl())) ? MapLink.geo(uri.toString()) : null;
                if (place != null) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(place)));
                        return true;
                    } catch (ActivityNotFoundException e) {
                        return false; // keine Karten-App: Apples Karten hier zeigen
                    }
                }
                if (!request.isForMainFrame() || isApple(uri)) return false;
                String scheme = uri.getScheme();
                if (request.hasGesture() && ("https".equals(scheme) || "http".equals(scheme) || "mailto".equals(scheme))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (ActivityNotFoundException e) {
                        toast("Keine App zum Öffnen gefunden");
                    }
                }
                return true;
            }

            /** iCloud wechselt meist ohne neues Laden der Seite; dann meldet nur dieser Aufruf die neue Adresse. */
            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                int own = localIndex(Uri.parse(url));
                if (own < 0 || returning) return;
                returning = true;
                timer.post(() -> {
                    if (isDestroyed()) return;
                    if (web.getVisibility() == View.VISIBLE) openLocal(own);
                    goBackFromLocal(0);
                });
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript(clickNote(), null);
                // Karten beginnt beim eigenen Standort; nach einem Nein fragt nur noch der Pfeil auf der Karte.
                if (locate && url.startsWith(MAPS_WEB)) {
                    locate = false;
                    if (mayLocate() || !Store.prefs(MainActivity.this).getBoolean("standort-gefragt", false)) view.evaluateJavascript(asset("karten.js"), null);
                }
                CookieManager.getInstance().flush();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                recreate();
                return true;
            }
        });

        web.setWebChromeClient(chooser);

        web.setDownloadListener((url, agent, disposition, mime, length) -> {
            if (!URLUtil.isHttpsUrl(url)) {
                toast("Dieser Download wird in der App nicht unterstützt");
                return;
            }
            String name = URLUtil.guessFileName(url, disposition, mime);
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) r.addRequestHeader("Cookie", cookie);
            r.addRequestHeader("User-Agent", agent);
            r.setMimeType(mime);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            getSystemService(DownloadManager.class).enqueue(r);
            toast("Lade " + name);
        });
    }

    private void setUpLocal() {
        WebSettings s = local.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        local.addJavascriptInterface(bridge, "CloudDeck");
        local.setWebChromeClient(chooser);
        local.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.getUrl().toString().startsWith(ORIGIN); // hier laedt nie eine fremde Seite
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (!"clouddeck.example".equals(u.getHost())) return null;
                String name = String.valueOf(u.getLastPathSegment());
                String type = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript" : "text/css";
                try {
                    return new WebResourceResponse(type, "utf-8", getAssets().open(name));
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                recreate();
                return true;
            }
        });
    }

    /** Antwort der Bruecke an die Oberflaeche; aus beliebigem Thread. */
    void reply(String json) {
        runOnUiThread(() -> { if (!isDestroyed()) local.evaluateJavascript("__reply(" + json + ")", null); });
    }

    void openOnWeb(String service) {
        runOnUiThread(() -> {
            online = service;
            local.setVisibility(View.GONE);
            web.setVisibility(View.VISIBLE);
            web.loadUrl(WEB + service + "/");
        });
    }

    /** Zeigt einen Ort in der Karten-App des Geraets; ohne eine solche App Apples Karten im Browser. */
    void openMap(String query) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(MapLink.search("0,0", query))));
        } catch (ActivityNotFoundException e) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(MAPS_WEB + "search?query=" + Uri.encode(query))));
            } catch (ActivityNotFoundException x) {
                throw new IllegalStateException("Keine Karten-App gefunden");
            }
        }
    }

    void showUnread(int n) {
        Unread.show(this, n);
        runOnUiThread(() -> {
            count.setText(Unread.label(n));
            count.setVisibility(n == 0 ? View.GONE : View.VISIBLE);
            tabs[0].setContentDescription(n == 0 ? "Mail" : "Mail, " + n + " ungelesene");
        });
    }

    void askForNotifications() {
        if (Build.VERSION.SDK_INT >= 33) runOnUiThread(() -> requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 2));
    }

    boolean unrestricted() { return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()); }

    void startPush() {
        if (!visible || !Push.wanted(this) || Store.load(this) == null) return;
        Push.start(this);
        if (unrestricted() || Store.prefs(this).getBoolean("akku-gefragt", false)) return;
        Store.prefs(this).edit().putBoolean("akku-gefragt", true).apply();
        new AlertDialog.Builder(this).setTitle("Neue E-Mails sofort melden")
                .setMessage("Damit Meldungen auch bei ausgeschaltetem Bildschirm ankommen, erlaube CloudDeck auf der nächsten Seite, im Hintergrund zu laufen. Das verbraucht etwas mehr Akku. Abschalten kannst du es im Zahnrad unter „Einstellungen“.")
                .setNegativeButton("Später", null).setPositiveButton("Weiter", (d, w) -> askForBattery()).show();
    }

    void askForBattery() {
        try { startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); }
        catch (ActivityNotFoundException e) { startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); }
    }

    private static boolean isApple(Uri uri) {
        String host = uri.getHost();
        if (!"https".equals(uri.getScheme()) || host == null) return false;
        for (String own : OWN_HOSTS) if (host.equals(own) || host.endsWith("." + own)) return true;
        return false;
    }

    /** Bringt die iCloud-Seite dorthin zurück, wo sie vor dem Wechsel stand. */
    private void goBackFromLocal(int round) {
        if (isDestroyed()) return;
        boolean there = localIndex(Uri.parse(String.valueOf(web.getUrl()))) < 0;
        if (there || round == 40) {
            returning = false;
            if (!there) web.loadUrl(WEB);
            return;
        }
        if (round % 10 == 0 && web.canGoBack()) web.goBack();
        timer.postDelayed(() -> goBackFromLocal(round + 1), 50);
    }

    private String note;
    /** Merkt sich auf der iCloud-Startseite die zuletzt angetippte Mail oder den Knopf für etwas Neues. */
    private String clickNote() {
        if (note == null) note = asset("icloud.js");
        return note;
    }

    private String asset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[4096];
            for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
            return out.toString("UTF-8");
        } catch (IOException e) {
            return "";
        }
    }

    /** Eigene Ansicht statt iCloud.com; eine dort angetippte Mail oder ein neuer Eintrag öffnet sich direkt. */
    private void openLocal(int index) {
        web.evaluateJavascript("window.__cloudDeckPick?__cloudDeckPick():''", json -> {
            if (isDestroyed()) return;
            String pick = "";
            try { pick = new JSONArray("[" + json + "]").optString(0); } catch (JSONException e) { /* dann nur die Ansicht */ }
            boolean loaded = localLoaded;
            boolean create = pick.equals("create"), mail = !create && index == 0 && !pick.isEmpty();
            bridge.create = create ? LOCAL[index] : null;
            if (mail) { bridge.wanted = 0; bridge.wantedText = pick; }
            open(index);
            if (loaded && (create || mail)) local.evaluateJavascript(create ? "window.__create&&__create()" : "window.__openMail&&__openMail()", null);
        });
    }

    /** Apple bietet die Anmeldung per Passcode in Apps nicht an; deshalb sind die Dienste, die sie brauchen, zunächst ausgeblendet. */
    static boolean onlineShown(Context c) { return Store.prefs(c).getBoolean("icloud-dienste", false); }

    private void showOnline(boolean on) {
        Store.prefs(this).edit().putBoolean("icloud-dienste", on).apply();
        nameLastTab();
        int now = Store.prefs(this).getInt("dienst", 0);
        // Auch Mail, Kalender und Kontakte koennen gerade online laufen.
        if (!on && now != MAPS && web.getVisibility() == View.VISIBLE) open(now < LOCAL.length ? now : 0);
        else select(now);
        toast(on ? "Fotos, Drive, Notizen und weitere stehen jetzt unter „Mehr“" : "iCloud-Dienste mit Anmeldung ausgeblendet");
    }

    /** Vierter Knopf: Fotos oder, solange die iCloud-Dienste ausgeblendet sind, Karten. */
    private int lastTab() { return onlineShown(this) ? ICONS.length - 1 : MAPS; }

    private void nameLastTab() {
        LinearLayout tab = tabs[ICONS.length - 1];
        boolean maps = lastTab() == MAPS;
        tab.setContentDescription(NAMES[lastTab()]);
        ((ImageView) ((FrameLayout) tab.getChildAt(0)).getChildAt(0)).setImageResource(maps ? R.drawable.ic_karten : R.drawable.ic_fotos);
        ((TextView) tab.getChildAt(1)).setText(NAMES[lastTab()]);
    }

    private void select(int index) {
        int slot = index == lastTab() ? ICONS.length - 1 : Math.min(index, ICONS.length);
        for (int i = 0; i < tabs.length; i++) paint(tabs[i], i == slot);
    }

    /** Führt die Adresse zu einem Dienst, den CloudDeck selbst anzeigt? Liefert dessen Nummer oder -1. */
    private int localIndex(Uri uri) {
        String host = uri.getHost();
        if (!"https".equals(uri.getScheme()) || !("icloud.com".equals(host) || "www.icloud.com".equals(host) || "www.icloud.com.cn".equals(host))) return -1;
        String first = uri.getPathSegments().isEmpty() ? "" : uri.getPathSegments().get(0);
        for (int i = 0; i < LOCAL.length; i++) if (LOCAL[i].equalsIgnoreCase(first)) return LOCAL[i].equals(online) ? -1 : i;
        return -1;
    }

    private void open(int index) {
        if (index >= LOCAL.length && index != MAPS && !onlineShown(this)) index = 0;
        Store.prefs(this).edit().putInt("dienst", index).apply();
        select(index);
        boolean own = index < LOCAL.length;
        local.setVisibility(own ? View.VISIBLE : View.GONE);
        web.setVisibility(own ? View.GONE : View.VISIBLE);
        locate = index == MAPS;
        if (!own) { online = null; web.loadUrl(index == MAPS ? MAPS_WEB : WEB + PATHS[index]); }
        else if (localLoaded) local.evaluateJavascript("location.hash='" + LOCAL[index] + "'", null);
        else { localLoaded = true; local.loadUrl(ORIGIN + "index.html#" + LOCAL[index]); }
    }

    private void showMore(View anchor) {
        PopupMenu menu = new PopupMenu(this, anchor);
        boolean online = onlineShown(this);
        for (int i = ICONS.length; online && i <= HOME; i++) {
            menu.getMenu().add(0, i, i, NAMES[i]);
            if (NAMES[i].equals("Wo ist?")) menu.getMenu().add(0, MAPS, i, NAMES[MAPS]);
        }
        menu.getMenu().add(1, 100, 100, "Neu laden");
        if (!getString(R.string.update_repo).isEmpty()) menu.getMenu().add(1, 102, 100, "Nach Updates suchen");
        menu.getMenu().add(1, 103, 100, "iCloud-Dienste mit Anmeldung").setCheckable(true).setChecked(online);
        menu.getMenu().add(1, 101, 101, "Abmelden …");
        menu.setOnMenuItemClickListener(item -> {
            if (item.getItemId() == 100) (local.getVisibility() == View.VISIBLE ? local : web).reload();
            else if (item.getItemId() == 101) confirmSignOut();
            else if (item.getItemId() == 102) checkForUpdate();
            else if (item.getItemId() == 103) showOnline(!online);
            else open(item.getItemId());
            return true;
        });
        menu.show();
    }

    private void offerUpdates() {
        if (getString(R.string.update_repo).isEmpty() || getPackageManager().canRequestPackageInstalls()) return;
        new AlertDialog.Builder(this).setTitle("Automatische Updates")
                .setMessage("Damit sich CloudDeck selbst aktualisieren kann, erlaube auf der nächsten Seite „Dieser Quelle vertrauen“. CloudDeck installiert damit nur eigene Updates.")
                .setNegativeButton("Später", null)
                .setPositiveButton("Weiter", (d, w) -> startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))))
                .show();
    }

    private void checkForUpdate() {
        if (!getPackageManager().canRequestPackageInstalls()) { offerUpdates(); return; }
        toast("Suche nach Updates …");
        new Thread(() -> {
            String result;
            try {
                Update.Release r = Update.find(this);
                result = r == null ? "CloudDeck ist aktuell" : "Update wird installiert. Die App schließt sich dabei kurz.";
                if (r != null) Update.install(this, r);
            } catch (Exception e) {
                result = "Update fehlgeschlagen: " + e.getMessage();
            }
            String text = result;
            runOnUiThread(() -> { if (!isDestroyed()) toast(text); });
        }).start();
    }

    private void confirmSignOut() {
        new AlertDialog.Builder(this)
                .setMessage("Anmeldung, App-Passwort und lokale Daten dieser App löschen? Deine Daten in iCloud bleiben unverändert.")
                .setNegativeButton("Abbrechen", null)
                .setPositiveButton("Löschen", (d, w) -> {
                    bridge.forget();
                    WebStorage.getInstance().deleteAllData();
                    localLoaded = false;
                    web.clearCache(true);
                    CookieManager.getInstance().removeAllCookies(ok -> {
                        CookieManager.getInstance().flush();
                        open(HOME);
                    });
                }).show();
    }

    private LinearLayout tab(String name, int icon) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setContentDescription(name);
        ImageView image = new ImageView(this);
        image.setImageResource(icon);
        FrameLayout top = new FrameLayout(this);
        top.addView(image, new FrameLayout.LayoutParams(dp(24), dp(24), Gravity.CENTER));
        if (icon == R.drawable.ic_mail) {
            count = new TextView(this);
            count.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 11); // waechst nicht mit der Schriftgroesse, sonst passt sie nicht
            count.setTextColor(0xFFFFFFFF);
            count.setTypeface(Typeface.DEFAULT_BOLD);
            count.setGravity(Gravity.CENTER);
            count.setMinWidth(dp(17));
            count.setPadding(dp(4), 0, dp(4), 0);
            count.setIncludeFontPadding(false);
            GradientDrawable red = new GradientDrawable();
            red.setColor(0xFFD7201C);
            red.setCornerRadius(dp(9));
            count.setBackground(red);
            count.setVisibility(View.GONE);
            FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(17), Gravity.TOP | Gravity.LEFT);
            at.leftMargin = dp(37); // rechte obere Ecke des Symbols; Platz bis „99+“
            top.addView(count, at);
        }
        box.addView(top, dp(72), dp(28));
        TextView text = new TextView(this);
        text.setText(name);
        text.setTextSize(11);
        text.setGravity(Gravity.CENTER);
        box.addView(text);
        return box;
    }

    private void paint(LinearLayout tab, boolean selected) {
        int color = selected ? (dark ? 0xFF409CFF : 0xFF0062CC) : (dark ? 0xFFB0B0B8 : 0xFF55555C);
        ((ImageView) ((FrameLayout) tab.getChildAt(0)).getChildAt(0)).setColorFilter(color);
        ((TextView) tab.getChildAt(1)).setTextColor(color);
        tab.setSelected(selected);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILE || fileCallback == null) return;
        Uri[] uris = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                uris = new Uri[]{data.getData()};
            }
        }
        fileCallback.onReceiveValue(uris);
        fileCallback = null;
    }

    @Override
    public void onBackPressed() {
        if (local.getVisibility() == View.VISIBLE)
            local.evaluateJavascript("window.__back?__back():false", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
        else if (web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.hasExtra("uid")) bridge.wanted = intent.getLongExtra("uid", 0);
        boolean loaded = localLoaded;
        if (intent.hasExtra("dienst")) open(intent.getIntExtra("dienst", 0));
        if (loaded && intent.hasExtra("uid")) local.evaluateJavascript("window.__openMail&&__openMail()", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        timer.post(tick);
        startPush();
    }

    @Override
    protected void onPause() {
        visible = false;
        timer.removeCallbacks(tick);
        Push.leave(this);
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        bridge.close();
        local.destroy();
        web.destroy();
        super.onDestroy();
    }

    private void toast(String text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
