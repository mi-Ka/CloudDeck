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
    private Wire imap;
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

    private Reply run(String cmd, byte[] literal) throws IOException {
        String t = "a" + (++tag);
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        imap.write(t + " " + cmd + (literal == null ? "" : " {" + literal.length + "}"));
        while (true) {
            String line = imap.readLine(all);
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
                    String status = run("SELECT " + quote(folder), null).status;
                    if (!status.startsWith("OK")) throw new ServerException("Ordner nicht verfügbar: " + status);
                    selected = folder;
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

    int unseen() throws IOException {
        String all = new String(imap("INBOX", "UID SEARCH UNSEEN UNDELETED", null), StandardCharsets.ISO_8859_1);
        for (String line : all.split("\r?\n"))
            if (line.startsWith("* SEARCH")) {
                String ids = line.substring(8).trim();
                return ids.isEmpty() ? 0 : ids.split(" +").length;
            }
        return 0;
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
                + "\r\nConnection: close\r\nUser-Agent: CloudDeck/1.1\r\nContent-Length: " + body.length
                + "\r\nAuthorization: Basic " + Base64.getEncoder().encodeToString(
                        (account.appleId + ":" + account.password).getBytes(StandardCharsets.UTF_8)) + "\r\n");
        for (Map.Entry<String, String> h : headers.entrySet()) {
            noLineBreaks(h.getKey() + h.getValue());
            head.append(h.getKey()).append(": ").append(h.getValue()).append("\r\n");
        }
        noLineBreaks(method + path);
        try (Wire w = new Wire(tls(connect(host, 443), host, 443))) {
            w.write(head.toString());
            if (body.length > 0) w.write(body);
            HttpResult r = new HttpResult();
            boolean chunked;
            int length;
            do {
                r.status = Integer.parseInt(w.readLine(null).split(" ")[1]);
                chunked = false;
                length = -1;
                for (String line; !(line = w.readLine(null)).isEmpty(); ) {
                    int colon = line.indexOf(':');
                    if (colon < 0) continue;
                    String key = line.substring(0, colon).toLowerCase(Locale.ROOT), value = line.substring(colon + 1).trim();
                    if (key.equals("location")) r.location = value;
                    else if (key.equals("etag")) r.etag = value;
                    else if (key.equals("content-length")) length = Integer.parseInt(value);
                    else if (key.equals("transfer-encoding")) chunked = value.toLowerCase(Locale.ROOT).contains("chunked");
                }
            } while (r.status < 200);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (r.status != 204 && r.status != 304) {
                if (chunked) {
                    for (int n; (n = Integer.parseInt(w.readLine(null).split(";")[0].trim(), 16)) > 0; ) {
                        w.readExact(n, out);
                        w.readLine(null);
                    }
                } else if (length >= 0) {
                    w.readExact(length, out);
                } else {
                    byte[] buf = new byte[16384];
                    for (int k; (k = w.in.read(buf)) > 0; ) out.write(buf, 0, k);
                }
            }
            r.body = out.toByteArray();
            return r;
        }
    }

    synchronized void close() {
        if (imap != null) imap.close();
        imap = null;
        selected = null;
    }
}
