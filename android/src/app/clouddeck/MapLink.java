package app.clouddeck;

import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.util.HashMap;
import java.util.Map;

/** Macht aus einem Link auf Apples Karten eine Adresse fuer die Karten-App des Geraets. */
final class MapLink {
    private MapLink() { }

    static boolean isMap(String url) {
        try {
            URI u = URI.create(url);
            return "https".equals(u.getScheme()) && "maps.apple.com".equalsIgnoreCase(u.getHost());
        } catch (RuntimeException e) {
            return false;
        }
    }

    /** Liefert geo:… oder null, wenn der Link keinen Ort nennt. */
    static String geo(String url) {
        if (!isMap(url)) return null;
        Map<String, String> p = new HashMap<>();
        String raw = URI.create(url).getRawQuery();
        try {
            if (raw != null) for (String part : raw.split("&")) {
                int i = part.indexOf('=');
                if (i > 0) p.put(part.substring(0, i), URLDecoder.decode(part.substring(i + 1), "UTF-8").trim());
            }
        } catch (Exception e) {
            return null;
        }
        String text = first(p, "destination", "daddr", "address");
        if (text != null) return search("0,0", text);
        String at = first(p, "coordinate", "ll"), name = first(p, "name");
        if (at != null) at = at.replace(" ", "");
        if (at != null && !at.matches("-?\\d+(\\.\\d+)?,-?\\d+(\\.\\d+)?")) at = null;
        text = first(p, "q", "query");
        if (text != null && at == null) return search("0,0", text);
        if (at == null) return name == null ? null : search("0,0", name);
        if (p.containsKey("ll") && text != null) name = text;
        return search(at, at + (name == null ? "" : "(" + name.replace('(', ' ').replace(')', ' ').trim() + ")"));
    }

    static String search(String at, String text) {
        try {
            return "geo:" + at + "?q=" + URLEncoder.encode(text, "UTF-8").replace("+", "%20");
        } catch (java.io.UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String first(Map<String, String> p, String... keys) {
        for (String k : keys) if (p.get(k) != null && !p.get(k).isEmpty()) return p.get(k);
        return null;
    }
}
