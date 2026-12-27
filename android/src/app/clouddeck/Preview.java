package app.clouddeck;

import java.io.ByteArrayOutputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Absender, Betreff und Textanfang fuer Benachrichtigungen. Ohne Android-Klassen, damit am PC testbar. */
final class Preview {
    static final String WHAT = "(UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] BODY.PEEK[TEXT]<0.8000>)";
    long uid;
    /** Beitrag zur Zahl am App-Symbol, siehe Unread.badge. */
    int number = 1;
    String from = "", subject = "", text = "";

    private static String latin(byte[] b) { return new String(b, StandardCharsets.ISO_8859_1); }
    private static byte[] raw(String s) { return s.getBytes(StandardCharsets.ISO_8859_1); }

    /** Fuer jede Nummer genau ein Eintrag: Laesst sich eine Mail nicht lesen, bleibt er leer, gemeldet wird sie trotzdem. */
    static List<Preview> all(byte[] reply, List<Long> uids) {
        List<Preview> read = new ArrayList<>(), out = new ArrayList<>();
        try { read = parse(reply); } catch (RuntimeException | StackOverflowError e) { /* dann ohne Vorschau */ }
        for (long uid : uids) {
            Preview p = new Preview();
            p.uid = uid;
            for (Preview r : read) if (r.uid == uid) p = r;
            out.add(p);
        }
        return out;
    }

    static List<Preview> parse(byte[] reply) {
        String s = latin(reply);
        List<Preview> out = new ArrayList<>();
        Pattern literal = Pattern.compile("\\{(\\d{1,9})\\}\r\n");
        int at = 0;
        while (at < s.length()) {
            // Eine Antwort: Zeile, in der Literale {n} als Rohdaten stehen.
            StringBuilder frame = new StringBuilder();
            String head = "", body = "";
            while (true) {
                int end = s.indexOf("\r\n", at);
                if (end < 0) end = s.length();
                String line = s.substring(at, Math.min(s.length(), end + 2));
                Matcher m = literal.matcher(line);
                boolean lit = m.find() && m.end() == line.length();
                frame.append(line);
                at = Math.min(s.length(), end + 2);
                if (!lit) break;
                int stop = Math.min(s.length(), at + Integer.parseInt(m.group(1)));
                if (line.contains("BODY[HEADER")) head = s.substring(at, stop); else if (line.contains("BODY[TEXT")) body = s.substring(at, stop);
                at = stop;
            }
            Matcher id = Pattern.compile("^\\* \\d+ FETCH .*?\\bUID (\\d+)", Pattern.DOTALL).matcher(frame);
            if (!id.find() || head.isEmpty()) continue;
            Preview p = new Preview();
            p.uid = Long.parseLong(id.group(1));
            String from = words(header(head, "From"));
            Matcher a = Pattern.compile("^\\s*\"?(.*?)\"?\\s*<([^>]*)>").matcher(from);
            p.from = a.find() ? (a.group(1).isEmpty() ? a.group(2) : a.group(1).replace("\\", "")) : from.trim();
            p.subject = words(header(head, "Subject")).trim();
            try {
                String t = text(head, body, 0);
                p.text = t == null ? "" : squeeze(t);
            } catch (RuntimeException | StackOverflowError e) { /* Absender und Betreff genuegen */ }
            out.add(p);
        }
        return out;
    }

    private static String squeeze(String t) {
        t = t.replaceAll("[\\s\\u00a0\\u00ad\\u034f\\u200b-\\u200f\\ufeff]+", " ").trim();
        if (t.length() <= 200) return t;
        int cut = Character.isHighSurrogate(t.charAt(199)) ? 199 : 200;
        return t.substring(0, cut) + "…";
    }

    static String header(String head, String name) {
        Matcher m = Pattern.compile("(?im)^" + name + ":[ \\t]*(.*)$").matcher(head.replaceAll("\r?\n[ \\t]+", " ").replace("\r", ""));
        return m.find() ? m.group(1) : "";
    }

    static String words(String s) {
        if (!s.chars().allMatch(c -> c < 128)) s = decode(raw(s), "utf-8");
        s = s.replaceAll("(=\\?[^?\\s]+\\?[bBqQ]\\?[^?]*\\?=)\\s+(?==\\?)", "$1");
        Matcher m = Pattern.compile("=\\?([^?\\s*]+)[^?\\s]*\\?([bBqQ])\\?([^?]*)\\?=").matcher(s);
        StringBuilder out = new StringBuilder();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        String set = null;
        int last = 0;
        while (m.find()) {
            // Zeichen koennen auf benachbarte Woerter verteilt sein: erst Bytes sammeln, dann umwandeln.
            if (set != null && (m.start() != last || !m.group(1).equalsIgnoreCase(set))) { out.append(decode(bytes.toByteArray(), set)); bytes.reset(); }
            out.append(s, last, m.start());
            set = m.group(1);
            byte[] b = m.group(2).equalsIgnoreCase("b") ? base64(m.group(3)) : quoted(m.group(3).replace('_', ' '));
            bytes.write(b, 0, b.length);
            last = m.end();
        }
        if (set != null) out.append(decode(bytes.toByteArray(), set));
        return out.append(s.substring(last)).toString();
    }

    private static String decode(byte[] b, String set) {
        try { return new String(b, Charset.forName(set)); } catch (IllegalArgumentException e) { return new String(b, StandardCharsets.UTF_8); }
    }

    private static byte[] base64(String s) {
        s = s.replaceAll("[^A-Za-z0-9+/]", "");
        if (s.length() % 4 == 1) s = s.substring(0, s.length() - 1);
        return Base64.getDecoder().decode(s);
    }

    private static byte[] quoted(String s) {
        s = s.replaceAll("[ \\t]+(?=\r?\n)", "").replaceAll("=\r?\n", "");
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '=' && i + 2 < s.length() && Character.digit(s.charAt(i + 1), 16) >= 0 && Character.digit(s.charAt(i + 2), 16) >= 0) {
                o.write(Integer.parseInt(s.substring(i + 1, i + 3), 16));
                i += 2;
            } else o.write(c);
        }
        return o.toByteArray();
    }

    private static String param(String value, String name) {
        Matcher m = Pattern.compile("(?i);\\s*" + name + "\\s*=\\s*(?:\"([^\"]*)\"|([^;\\s]+))").matcher(value);
        return !m.find() ? "" : m.group(1) != null ? m.group(1) : m.group(2);
    }

    /** Erster lesbarer Text; null, wenn der Teil keinen enthaelt (Bild, Anhang). Vertraegt abgeschnittene Mails. */
    private static String text(String head, String body, int depth) {
        String type = header(head, "Content-Type"), kind = type.isEmpty() ? "text/plain" : type.split(";")[0].trim().toLowerCase();
        String mark = param(type, "boundary");
        if (kind.startsWith("multipart/")) {
            if (mark.isEmpty() || depth > 8) return null;
            String html = null;
            for (String part : ("\r\n" + body).split("\r?\n" + Pattern.quote("--" + mark) + "[ \\t]*(?=--|\r?\n)")) {
                if (part.startsWith("--") || !(part.startsWith("\r\n") || part.startsWith("\n"))) continue;
                part = part.replaceFirst("^\r?\n", "");
                boolean bare = part.startsWith("\r\n") || part.startsWith("\n");
                Matcher gap = Pattern.compile("\r?\n\r?\n").matcher(part);
                if (!bare && !gap.find()) continue;
                String h = bare ? "" : part.substring(0, gap.start()), t = text(h, bare ? part : part.substring(gap.end()), depth + 1);
                if (t == null || t.trim().isEmpty()) continue;
                if (header(h, "Content-Type").toLowerCase().startsWith("text/html")) { if (html == null) html = t; } else return t;
            }
            return html;
        }
        if (!kind.equals("text/plain") && !kind.equals("text/html") || header(head, "Content-Disposition").toLowerCase().startsWith("attachment")) return null;
        String enc = header(head, "Content-Transfer-Encoding").trim().toLowerCase(), set = param(type, "charset");
        byte[] data = enc.equals("base64") ? base64(body) : enc.equals("quoted-printable") ? quoted(body) : raw(body);
        String t = decode(data, set.isEmpty() ? "utf-8" : set);
        return kind.equals("text/html") ? plain(t) : t;
    }

    static String plain(String html) {
        String t = html.replaceAll("(?is)<!--.*?(-->|$)", "").replaceAll("(?is)<(style|script|head|title)\\b.*?(</\\1>|$)", "").replaceAll("(?s)<[^>]*(>|$)", " ");
        Matcher m = Pattern.compile("&#(x?)([0-9a-fA-F]{1,6});").matcher(t);
        StringBuffer b = new StringBuffer();
        while (m.find()) {
            String c;
            try { c = new String(Character.toChars(Integer.parseInt(m.group(2), m.group(1).isEmpty() ? 10 : 16))); } catch (IllegalArgumentException e) { c = " "; }
            m.appendReplacement(b, Matcher.quoteReplacement(c));
        }
        m.appendTail(b);
        String[] names = {"nbsp", " ", "auml", "ä", "ouml", "ö", "uuml", "ü", "Auml", "Ä", "Ouml", "Ö", "Uuml", "Ü", "szlig", "ß", "euro", "€", "ndash", "–", "mdash", "—",
                "hellip", "…", "bdquo", "„", "ldquo", "“", "rdquo", "”", "rsquo", "’", "zwnj", "", "shy", "", "lt", "<", "gt", ">", "quot", "\"", "apos", "'", "amp", "&"};
        t = b.toString();
        for (int i = 0; i < names.length; i += 2) t = t.replace("&" + names[i] + ";", names[i + 1]);
        return t;
    }
}
