package app.clouddeck;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/** IMAP, SMTP, CalDAV/CardDAV. Gegenstueck zu windows/Net.cs; ohne Android-Klassen, damit am PC testbar. */
class Net {
    static class LoginException extends IOException { LoginException(String m) { super(m); } }

    /** Der Server hat geantwortet, aber abgelehnt: nicht wiederholen. */
    static class ServerException extends IOException { ServerException(String m) { super(m); } }

    static class Account {
        final String appleId, mail, name, password;
        Account(String appleId, String mail, String name, String password) {
            this.appleId = appleId; this.mail = mail; this.name = name; this.password = password;
        }
    }

    static class HttpResult { int status; String location, etag; byte[] body; }

    static class Reply { byte[] all; String status; }

    private static final String IMAP = "imap.mail.me.com", SMTP = "smtp.mail.me.com";
    private final Account account;
    private volatile Wire imap;
    /** Aus der Antwort auf SELECT: Nummernkreis des Ordners und naechste freie Nummer. */
    volatile long validity, uidNext;
    private final Object line = new Object();
    private int turn, waiting;
    private boolean pending;

    /** Es gibt etwas Neues: Geraet wach halten. */
    protected void awake() { }
    private String selected;
    private int tag;

    Net(Account account) { this.account = account; }

    /** Im Test ueberschrieben. */
    protected Socket connect(String host, int port) throws IOException {
        Socket s = new Socket();
        try {
            s.connect(new InetSocketAddress(host, port), 20000);
        } catch (IOException e) { s.close(); throw e; }
        s.setSoTimeout(60000);
        return s;
    }

    /** Im Test ueberschrieben. */
    protected Socket tls(Socket plain, String host, int port) throws IOException {
        SSLSocket s = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(plain, host, port, true);
        SSLParameters p = s.getSSLParameters();
        p.setEndpointIdentificationAlgorithm("HTTPS"); // Hostnamen im Zertifikat pruefen
        s.setSSLParameters(p);
        s.startHandshake();
        return s;
    }

    private static class Wire implements Closeable {
        Socket socket;
        InputStream in;
        OutputStream out;

        Wire(Socket s) throws IOException { use(s); }

        void use(Socket s) throws IOException {
            socket = s;
            in = new BufferedInputStream(s.getInputStream(), 16384);
            out = s.getOutputStream();
        }

        void write(byte[] b) throws IOException { out.write(b); out.flush(); }
        void write(String line) throws IOException { write((line + "\r\n").getBytes(StandardCharsets.ISO_8859_1)); }

        String readLine(ByteArrayOutputStream copy) throws IOException {
            StringBuilder s = new StringBuilder();
            while (true) {
                int b = in.read();
                if (b < 0) throw new EOFException("Verbindung wurde vom Server beendet");
                if (copy != null) copy.write(b);
                if (b == '\n') return s.toString();
                if (b != '\r') s.append((char) b);
            }
        }

        void readExact(int n, ByteArrayOutputStream copy) throws IOException {
            byte[] buf = new byte[16384];
            while (n > 0) {
                int k = in.read(buf, 0, Math.min(n, buf.length));
                if (k < 0) throw new EOFException("Verbindung wurde vom Server beendet");
                copy.write(buf, 0, k);
                n -= k;
            }
        }

        @Override public void close() { try { socket.close(); } catch (IOException ignored) { } }
    }

    private static void noLineBreaks(String s) {
        for (char c : s.toCharArray()) if (c == '\r' || c == '\n' || c == 0) throw new IllegalArgumentException("Ungültiges Zeichen");
    }

    private static String quote(String s) {
        noLineBreaks(s);
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    /** Seit Beginn von news() hat der Server nebenbei eine weitere Mail gemeldet; beim Warten wiederholt er das nicht. */
    volatile boolean arrivals;

    private Reply run(String cmd, byte[] literal) throws IOException {
        String t = "a" + (++tag);
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        imap.write(t + " " + cmd + (literal == null ? "" : " {" + literal.length + "}"));
        while (true) {
            String line = imap.readLine(all);
            if (line.startsWith("* ") && line.endsWith(" EXISTS")) arrivals = true;
            if (literal != null && line.startsWith("+")) {
                imap.write(literal);
                imap.write("");
                literal = null;
                continue;
            }
            int open = line.endsWith("}") ? line.lastIndexOf('{') : -1;
            if (open >= 0 && line.substring(open + 1, line.length() - 1).matches("\\d{1,9}")) {
                imap.readExact(Integer.parseInt(line.substring(open + 1, line.length() - 1)), all);
                continue;
            }
            if (line.startsWith(t + " ")) {
                Reply r = new Reply();
                r.status = line.substring(t.length() + 1);
                r.all = all.toByteArray();
                return r;
            }
        }
    }

    private void connectImap() throws IOException {
        imap = new Wire(tls(connect(IMAP, 993), IMAP, 993));
        selected = null;
        imap.readLine(null);
        String status = run("LOGIN " + quote(account.mail) + " " + quote(account.password), null).status;
        if (!status.startsWith("OK")) {
            close();
            throw new LoginException("Apple hat die Anmeldung für Mail abgelehnt: " + status);
        }
    }

    synchronized byte[] imap(String folder, String cmd, byte[] literal) throws IOException {
        noLineBreaks(cmd);
        for (int attempt = 0; ; attempt++) {
            boolean reused = imap != null;
            try {
                if (imap == null) connectImap();
                if (folder != null && !folder.isEmpty() && !folder.equals(selected)) {
                    selected = null;
                    Reply opened = run("SELECT " + quote(folder), null);
                    String status = opened.status;
                    if (!status.startsWith("OK")) throw new ServerException("Ordner nicht verfügbar: " + status);
                    selected = folder;
                    validity = number(opened.all, "UIDVALIDITY");
                    uidNext = number(opened.all, "UIDNEXT");
                }
                return run(cmd, literal).all;
            } catch (LoginException | ServerException e) {
                throw e;
            } catch (IOException e) {
                close();
                // Ruhende Verbindungen werden getrennt; nur ungefaehrliche Befehle wiederholen.
                if (!reused || attempt > 0 || cmd.startsWith("APPEND")) throw e;
            }
        }
    }

    private static long number(byte[] reply, String key) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\\[" + key + " (\\d{1,18})\\]").matcher(new String(reply, StandardCharsets.ISO_8859_1));
        return m.find() ? Long.parseLong(m.group(1)) : 0;
    }

    /** Erst nach der Anmeldung nennt der Server alle Faehigkeiten. */
    boolean canIdle() throws IOException {
        return (" " + new String(imap("INBOX", "CAPABILITY", null), StandardCharsets.ISO_8859_1).replaceAll("[\r\n]", " ") + " ").contains(" IDLE ");
    }

    /** Wartet im geoeffneten Ordner, bis der Server etwas meldet oder poke() aufgerufen wird. */
    synchronized void idle() throws IOException {
        Wire w = imap;
        if (w == null || selected == null) throw new IOException("Nicht verbunden");
        w.socket.setSoTimeout(29 * 60000);
        String t = "a" + (++tag);
        boolean news = false;
        try {
            w.write(t + " IDLE");
            while (true) {
                String s = w.readLine(null);
                if (s.startsWith(t + " ")) {
                    if (!s.startsWith(t + " OK")) throw new ServerException("IDLE: " + s);
                    return;
                }
                if (s.startsWith("+")) synchronized (line) { waiting = ++turn; news |= pending; }
                else if (s.matches("\\* \\d+ (EXISTS|EXPUNGE|FETCH.*)")) { news = true; awake(); }
                if (news) poke();
            }
        } finally {
            synchronized (line) { waiting = 0; pending = false; }
            if (!w.socket.isClosed()) w.socket.setSoTimeout(60000);
        }
    }

    /** Beendet das Warten; liefert die Nummer der Runde oder 0, wenn gerade nicht gewartet wird. */
    int poke() {
        synchronized (line) {
            Wire w = imap;
            if (waiting <= 0 || w == null) { pending |= waiting == 0; return 0; }
            int now = waiting;
            waiting = -now; // DONE nur einmal senden
            try { w.write("DONE"); } catch (IOException e) { kill(); }
            return now;
        }
    }

    boolean idling(int round) { synchronized (line) { return waiting == -round; } }

    /** Trennt sofort, auch waehrend ein anderer Thread wartet. */
    void kill() { Wire w = imap; if (w != null) w.close(); }

    int unseen() throws IOException { return unseenIds().size(); }

    List<Long> unseenIds() throws IOException { return search("UNSEEN UNDELETED"); }

    /** Was seit der letzten Pruefung eingetroffen ist. */
    static class News {
        /** Alle ungelesenen Mails; davon neu (neueste zuerst); hoechste bekannte Nummer. */
        List<Long> open, fresh = new java.util.ArrayList<>();
        long last;
    }

    /** series und last: Nummernkreis und hoechste Nummer der letzten Pruefung. Jede Mail gilt hoechstens einmal als neu. */
    News news(long series, long last) throws IOException {
        News r = new News();
        imap("INBOX", "NOOP", null);
        arrivals = false;
        boolean first = series != validity;
        // Zuerst alle Neuankoemmlinge, auch schon gelesene: Wird so eine Mail spaeter wieder ungelesen, ist sie trotzdem nicht neu.
        List<Long> arrived = first ? new java.util.ArrayList<>() : search("UID " + (last + 1) + ":*");
        r.open = unseenIds();
        r.last = first ? uidNext - 1 : last;
        // Beim ersten Mal (oder wenn Apple die Nummern neu vergibt) nur merken, nicht alles Alte melden.
        if (!first) for (long u : r.open) if (u > last) r.fresh.add(u);
        r.fresh.sort(java.util.Collections.reverseOrder());
        for (long u : arrived) r.last = Math.max(r.last, u);
        for (long u : r.open) r.last = Math.max(r.last, u);
        return r;
    }

    private List<Long> search(String what) throws IOException {
        List<Long> out = new java.util.ArrayList<>();
        String all = new String(imap("INBOX", "UID SEARCH " + what, null), StandardCharsets.ISO_8859_1);
        for (String line : all.split("\r?\n"))
            if (line.startsWith("* SEARCH")) {
                for (String id : line.substring(8).trim().split(" +")) if (!id.isEmpty()) out.add(Long.parseLong(id));
            }
        return out;
    }

    private static void expect(Wire w, char code, String what) throws IOException {
        String line;
        do line = w.readLine(null); while (line.length() > 3 && line.charAt(3) == '-');
        if (line.isEmpty() || line.charAt(0) != code) throw new ServerException(what + ": " + line);
    }

    void smtp(String from, List<String> to, byte[] data) throws IOException {
        try (Wire w = new Wire(connect(SMTP, 587))) {
            expect(w, '2', "Postausgang nicht erreichbar");
            w.write("EHLO clouddeck"); expect(w, '2', "EHLO");
            w.write("STARTTLS"); expect(w, '2', "Verschlüsselung nicht möglich");
            w.use(tls(w.socket, SMTP, 587));
            w.write("EHLO clouddeck"); expect(w, '2', "EHLO");
            w.write("AUTH PLAIN " + Base64.getEncoder().encodeToString(
                    ("\0" + account.mail + "\0" + account.password).getBytes(StandardCharsets.UTF_8)));
            expect(w, '2', "Anmeldung am Postausgang abgelehnt");
            noLineBreaks(from);
            w.write("MAIL FROM:<" + from + ">"); expect(w, '2', "Absender abgelehnt");
            for (String r : to) {
                noLineBreaks(r);
                w.write("RCPT TO:<" + r + ">"); expect(w, '2', "Empfänger " + r + " abgelehnt");
            }
            w.write("DATA"); expect(w, '3', "Senden abgelehnt");
            ByteArrayOutputStream m = new ByteArrayOutputStream(data.length + 100);
            boolean lineStart = true;
            for (byte b : data) {
                if (lineStart && b == '.') m.write('.');
                m.write(b);
                lineStart = b == '\n';
            }
            w.write(m.toByteArray());
            w.write(lineStart ? "." : "\r\n."); expect(w, '2', "Senden abgelehnt");
            w.write("QUIT");
        }
    }

    /** Kleiner HTTP/1.1-Client, weil HttpURLConnection PROPFIND und REPORT nicht erlaubt. */
    HttpResult http(String method, String url, Map<String, String> headers, byte[] body) throws IOException {
        URI u = URI.create(url);
        String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
        if (!"https".equals(u.getScheme()) || !host.endsWith(".icloud.com") || (u.getPort() != -1 && u.getPort() != 443))
            throw new ServerException("Adresse nicht erlaubt: " + host);
        String path = u.getRawPath() == null || u.getRawPath().isEmpty() ? "/" : u.getRawPath();
        if (u.getRawQuery() != null) path += "?" + u.getRawQuery();
        StringBuilder head = new StringBuilder(method + " " + path + " HTTP/1.1\r\nHost: " + host
                + "\r\nAccept-Encoding: gzip\r\nUser-Agent: CloudDeck/1.1\r\nContent-Length: " + body.length
                + "\r\nAuthorization: Basic " + Base64.getEncoder().encodeToString(
                        (account.appleId + ":" + account.password).getBytes(StandardCharsets.UTF_8)) + "\r\n");
        for (Map.Entry<String, String> h : headers.entrySet()) {
            noLineBreaks(h.getKey() + h.getValue());
            head.append(h.getKey()).append(": ").append(h.getValue()).append("\r\n");
        }
        noLineBreaks(method + path);
        head.append("\r\n");
        // Offene Verbindung wiederverwenden: spart je Anfrage den Verbindungsaufbau. Aenderungen immer auf einer
        // frischen Verbindung, weil sie nach einem Abbruch nicht gefahrlos wiederholt werden duerfen.
        Wire old = method.equals("PUT") || method.equals("DELETE") ? null : take(host);
        if (old != null) {
            try { return exchange(old, host, head.toString(), body); } catch (IOException e) { /* ruhend getrennt: neu verbinden */ }
        }
        return exchange(new Wire(tls(connect(host, 443), host, 443)), host, head.toString(), body);
    }

    private static class Idle { String host; Wire wire; long since; }
    private final java.util.ArrayDeque<Idle> idle = new java.util.ArrayDeque<>();

    private Wire take(String host) {
        synchronized (idle) {
            for (java.util.Iterator<Idle> i = idle.iterator(); i.hasNext(); ) {
                Idle x = i.next();
                boolean stale = System.nanoTime() - x.since > 30_000_000_000L;
                if (!stale && !x.host.equals(host)) continue;
                i.remove();
                if (!stale) return x.wire;
                x.wire.close();
            }
        }
        return null;
    }

    private void give(String host, Wire w) {
        Idle x = new Idle();
        x.host = host; x.wire = w; x.since = System.nanoTime();
        synchronized (idle) {
            idle.addFirst(x);
            if (idle.size() > 8) idle.removeLast().wire.close();
        }
    }

    private HttpResult exchange(Wire w, String host, String head, byte[] body) throws IOException {
        boolean keep = false;
        try {
            byte[] h = head.getBytes(StandardCharsets.ISO_8859_1), all = java.util.Arrays.copyOf(h, h.length + body.length);
            System.arraycopy(body, 0, all, h.length, body.length);
            w.write(all);
            HttpResult r = new HttpResult();
            boolean chunked, gzip, end;
            int length;
            do {
                String[] first = w.readLine(null).split(" ");
                if (first.length < 2) throw new IOException("Unerwartete Antwort");
                r.status = Integer.parseInt(first[1]);
                end = !first[0].equals("HTTP/1.1");
                chunked = gzip = false;
                length = -1;
                for (String line; !(line = w.readLine(null)).isEmpty(); ) {
                    int colon = line.indexOf(':');
                    if (colon < 0) continue;
                    String key = line.substring(0, colon).toLowerCase(Locale.ROOT), value = line.substring(colon + 1).trim();
                    if (key.equals("location")) r.location = value;
                    else if (key.equals("etag")) r.etag = value;
                    else if (key.equals("content-length")) length = Integer.parseInt(value);
                    else if (key.equals("transfer-encoding")) chunked = value.toLowerCase(Locale.ROOT).contains("chunked");
                    else if (key.equals("content-encoding")) gzip = value.equalsIgnoreCase("gzip");
                    else if (key.equals("connection")) end |= value.equalsIgnoreCase("close");
                }
            } while (r.status < 200);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (r.status != 204 && r.status != 304) {
                if (chunked) {
                    for (int n; (n = Integer.parseInt(w.readLine(null).split(";")[0].trim(), 16)) > 0; ) {
                        w.readExact(n, out);
                        w.readLine(null);
                    }
                    while (!w.readLine(null).isEmpty()) { /* Nachspann */ }
                } else if (length >= 0) {
                    w.readExact(length, out);
                } else {
                    end = true;
                    byte[] buf = new byte[16384];
                    for (int k; (k = w.in.read(buf)) > 0; ) out.write(buf, 0, k);
                }
            }
            r.body = out.toByteArray();
            if (gzip && r.body.length > 0) {
                ByteArrayOutputStream plain = new ByteArrayOutputStream();
                try (InputStream z = new java.util.zip.GZIPInputStream(new java.io.ByteArrayInputStream(r.body))) {
                    byte[] buf = new byte[16384];
                    for (int k; (k = z.read(buf)) > 0; ) plain.write(buf, 0, k);
                }
                r.body = plain.toByteArray();
            }
            keep = !end;
            return r;
        } finally {
            if (keep) give(host, w); else w.close();
        }
    }

    synchronized void close() {
        if (imap != null) imap.close();
        imap = null;
        selected = null;
        synchronized (idle) { for (Idle x : idle) x.wire.close(); idle.clear(); }
    }
}
