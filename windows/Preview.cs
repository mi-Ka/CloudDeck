// Absender, Betreff und Textanfang fuer Benachrichtigungen. Gegenstueck: android/src/app/clouddeck/Preview.java
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace CloudDeck
{
    class Preview
    {
        public const string What = "(UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] BODY.PEEK[TEXT]<0.8000>)";
        static readonly Encoding Latin1 = Encoding.GetEncoding(28591);
        public long Uid;
        public string From = "", Subject = "", Text = "";

        public static List<Preview> Parse(byte[] reply)
        {
            string s = Latin1.GetString(reply);
            List<Preview> result = new List<Preview>();
            int at = 0;
            while (at < s.Length)
            {
                // Eine Antwort: Zeile, in der Literale {n} als Rohdaten stehen.
                StringBuilder frame = new StringBuilder();
                string head = "", body = "";
                while (true)
                {
                    int end = s.IndexOf("\r\n", at, StringComparison.Ordinal);
                    end = end < 0 ? s.Length : end + 2;
                    string line = s.Substring(at, end - at);
                    Match m = Regex.Match(line, @"\{(\d{1,9})\}\r\n\z");
                    frame.Append(line);
                    at = end;
                    if (!m.Success) break;
                    int stop = Math.Min(s.Length, at + int.Parse(m.Groups[1].Value));
                    if (line.Contains("BODY[HEADER")) head = s.Substring(at, stop - at);
                    else if (line.Contains("BODY[TEXT")) body = s.Substring(at, stop - at);
                    at = stop;
                }
                Match id = Regex.Match(frame.ToString(), @"^\* \d+ FETCH .*?\bUID (\d+)", RegexOptions.Singleline);
                if (!id.Success || head.Length == 0) continue;
                Preview p = new Preview { Uid = long.Parse(id.Groups[1].Value) };
                string from = Words(Header(head, "From"));
                Match a = Regex.Match(from, "^\\s*\"?(.*?)\"?\\s*<([^>]*)>");
                p.From = !a.Success ? from.Trim() : a.Groups[1].Length == 0 ? a.Groups[2].Value : a.Groups[1].Value.Replace("\\", "");
                p.Subject = Words(Header(head, "Subject")).Trim();
                p.Text = Squeeze(Read(head, body, 0) ?? "");
                result.Add(p);
            }
            return result;
        }

        static string Squeeze(string t) { return Cut(Regex.Replace(t, "[\\s\u00a0\u00ad\u034f\u200b-\u200f\ufeff]+", " ").Trim(), 200); }

        public static string Cut(string t, int max)
        {
            if (t.Length <= max) return t;
            return t.Substring(0, char.IsHighSurrogate(t[max - 2]) ? max - 2 : max - 1) + "…";
        }

        static string Header(string head, string name)
        {
            Match m = Regex.Match(Regex.Replace(head, "\r?\n[ \t]+", " ").Replace("\r", ""), "^" + name + ":[ \t]*(.*)$", RegexOptions.Multiline | RegexOptions.IgnoreCase);
            return m.Success ? m.Groups[1].Value : "";
        }

        static string Words(string s)
        {
            if (Regex.IsMatch(s, "[^\0-\x7f]")) s = Encoding.UTF8.GetString(Latin1.GetBytes(s));
            s = Regex.Replace(s, @"(=\?[^?\s]+\?[bBqQ]\?[^?]*\?=)\s+(?==\?)", "$1");
            StringBuilder o = new StringBuilder();
            MemoryStream bytes = new MemoryStream();
            string set = null;
            int last = 0;
            foreach (Match m in Regex.Matches(s, @"=\?([^?\s*]+)[^?\s]*\?([bBqQ])\?([^?]*)\?="))
            {
                // Zeichen koennen auf benachbarte Woerter verteilt sein: erst Bytes sammeln, dann umwandeln.
                if (set != null && (m.Index != last || !m.Groups[1].Value.Equals(set, StringComparison.OrdinalIgnoreCase))) { o.Append(Decode(bytes.ToArray(), set)); bytes.SetLength(0); }
                o.Append(s, last, m.Index - last);
                set = m.Groups[1].Value;
                byte[] b = m.Groups[2].Value.ToLowerInvariant() == "b" ? Base64(m.Groups[3].Value) : Quoted(m.Groups[3].Value.Replace('_', ' '));
                bytes.Write(b, 0, b.Length);
                last = m.Index + m.Length;
            }
            if (set != null) o.Append(Decode(bytes.ToArray(), set));
            return o.Append(s.Substring(last)).ToString();
        }

        static string Decode(byte[] b, string set)
        {
            try { return Encoding.GetEncoding(set).GetString(b); } catch (ArgumentException) { return Encoding.UTF8.GetString(b); }
        }

        static byte[] Base64(string s)
        {
            s = Regex.Replace(s, "[^A-Za-z0-9+/]", "");
            if (s.Length % 4 == 1) s = s.Substring(0, s.Length - 1);
            return Convert.FromBase64String(s.PadRight((s.Length + 3) / 4 * 4, '='));
        }

        static byte[] Quoted(string s)
        {
            s = Regex.Replace(Regex.Replace(s, "[ \t]+(?=\r?\n)", ""), "=\r?\n", "");
            return Latin1.GetBytes(Regex.Replace(s, "=([0-9A-Fa-f]{2})", delegate(Match m) { return ((char)int.Parse(m.Groups[1].Value, NumberStyles.HexNumber)).ToString(); }));
        }

        static string Param(string value, string name)
        {
            Match m = Regex.Match(value, ";\\s*" + name + "\\s*=\\s*(?:\"([^\"]*)\"|([^;\\s]+))", RegexOptions.IgnoreCase);
            return m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value;
        }

        // Erster lesbarer Text; null, wenn der Teil keinen enthaelt (Bild, Anhang). Vertraegt abgeschnittene Mails.
        static string Read(string head, string body, int depth)
        {
            string type = Header(head, "Content-Type"), kind = type.Length == 0 ? "text/plain" : type.Split(';')[0].Trim().ToLowerInvariant();
            if (kind.StartsWith("multipart/"))
            {
                string mark = Param(type, "boundary"), html = null;
                if (mark.Length == 0 || depth > 8) return null;
                foreach (string raw in Regex.Split("\r\n" + body, "\r?\n" + Regex.Escape("--" + mark) + "[ \t]*(?=--|\r?\n)"))
                {
                    if (!Regex.IsMatch(raw, "^\r?\n")) continue;
                    string part = Regex.Replace(raw, "^\r?\n", "");
                    bool bare = Regex.IsMatch(part, "^\r?\n");
                    Match gap = Regex.Match(part, "\r?\n\r?\n");
                    if (!bare && !gap.Success) continue;
                    string h = bare ? "" : part.Substring(0, gap.Index), t = Read(h, bare ? part : part.Substring(gap.Index + gap.Length), depth + 1);
                    if (string.IsNullOrWhiteSpace(t)) continue;
                    if (!Header(h, "Content-Type").StartsWith("text/html", StringComparison.OrdinalIgnoreCase)) return t;
                    html = html ?? t;
                }
                return html;
            }
            if (kind != "text/plain" && kind != "text/html" || Header(head, "Content-Disposition").StartsWith("attachment", StringComparison.OrdinalIgnoreCase)) return null;
            string enc = Header(head, "Content-Transfer-Encoding").Trim().ToLowerInvariant(), set = Param(type, "charset");
            byte[] data = enc == "base64" ? Base64(body) : enc == "quoted-printable" ? Quoted(body) : Latin1.GetBytes(body);
            string text = Decode(data, set.Length == 0 ? "utf-8" : set);
            return kind == "text/html" ? Plain(text) : text;
        }

        static string Plain(string html)
        {
            RegexOptions o = RegexOptions.Singleline | RegexOptions.IgnoreCase;
            html = Regex.Replace(Regex.Replace(html, "<!--.*?(-->|$)", "", o), @"<(style|script|head|title)\b.*?(</\1>|$)", "", o);
            return WebUtility.HtmlDecode(Regex.Replace(html, "<[^>]*(>|$)", " ", o));
        }
    }
}
