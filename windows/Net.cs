// Verbindung zu Apples Standardschnittstellen (IMAP, SMTP, CalDAV/CardDAV).
// Das App-Passwort bleibt in dieser Schicht; die Oberflaeche bekommt es nie zu sehen.
// Gegenstueck fuer Android: android/src/app/clouddeck/Net.java
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;

namespace CloudDeck
{
    class LoginException : Exception { public LoginException(string m) : base(m) { } }

    class Account
    {
        public string AppleId, Mail, Name, Password;

        static string FileIn(string dir) { return Path.Combine(dir, "konto.bin"); }

        // DPAPI: nur dieses Windows-Benutzerkonto kann die Datei entschluesseln.
        public static Account Load(string dir)
        {
            if (!File.Exists(FileIn(dir))) return null;
            try
            {
                byte[] raw = ProtectedData.Unprotect(File.ReadAllBytes(FileIn(dir)), null, DataProtectionScope.CurrentUser);
                string[] p = Encoding.UTF8.GetString(raw).Split('\n');
                return new Account { AppleId = p[0], Mail = p[1], Name = p[2], Password = p[3] };
            }
            catch (CryptographicException) { return null; }
        }

        public void Save(string dir)
        {
            byte[] raw = Encoding.UTF8.GetBytes(string.Join("\n", AppleId, Mail, Name, Password));
            File.WriteAllBytes(FileIn(dir), ProtectedData.Protect(raw, null, DataProtectionScope.CurrentUser));
        }

        public static void Delete(string dir) { File.Delete(FileIn(dir)); }
    }

    class HttpResult { public int Status; public string Location, ETag; public byte[] Body; }

    class Net
    {
        const string ImapHost = "imap.mail.me.com", SmtpHost = "smtp.mail.me.com";
        static readonly Encoding Latin1 = Encoding.GetEncoding(28591);
        readonly Account account;
        readonly object gate = new object();
        Wire imap;
        string selected;
        int tag;
        // Aus der Antwort auf SELECT: Nummernkreis des Ordners und naechste freie Nummer.
        public long Validity, UidNext;

        static Net()
        {
            // Mehrere Anfragen zugleich und ohne Rueckfrage vor dem Senden; Verbindungen bleiben offen.
            ServicePointManager.DefaultConnectionLimit = 8;
            ServicePointManager.Expect100Continue = false;
            ServicePointManager.UseNagleAlgorithm = false;
        }

        public Net(Account a) { account = a; }

        // Zeilenweises Lesen/Schreiben ueber eine (verschluesselte) Verbindung.
        class Wire : IDisposable
        {
            readonly TcpClient tcp;
            Stream stream;
            readonly byte[] buffer = new byte[16384];
            int pos, len;

            public Wire(string host, int port, bool tls)
            {
                tcp = new TcpClient();
#if TEST
                host = "127.0.0.1"; port += int.Parse(Environment.GetEnvironmentVariable("CLOUDDECK_TESTBASIS") ?? "20000"); tls = false;
#endif
                try
                {
                    if (!tcp.ConnectAsync(host, port).Wait(20000)) throw new IOException("Zeitüberschreitung beim Verbinden mit " + host);
                    tcp.SendTimeout = tcp.ReceiveTimeout = 60000;
                    stream = tcp.GetStream();
                    if (tls) StartTls(host);
                }
                catch { tcp.Close(); throw; }
            }

            public void StartTls(string host)
            {
#if !TEST
                pos = len = 0; // nichts uebernehmen, was vor der Verschluesselung kam
                SslStream ssl = new SslStream(stream, false);
                ssl.AuthenticateAsClient(host); // prueft Zertifikat und Hostnamen
                stream = ssl;
#endif
            }

            public void Write(byte[] data) { stream.Write(data, 0, data.Length); stream.Flush(); }
            public void Write(string line) { Write(Latin1.GetBytes(line + "\r\n")); }

            int ReadByte()
            {
                if (pos == len)
                {
                    len = stream.Read(buffer, 0, buffer.Length); pos = 0;
                    if (len <= 0) { len = 0; throw new IOException("Verbindung wurde vom Server beendet"); }
                }
                return buffer[pos++];
            }

            public string ReadLine(MemoryStream copy)
            {
                StringBuilder s = new StringBuilder();
                while (true)
                {
                    int b = ReadByte();
                    if (copy != null) copy.WriteByte((byte)b);
                    if (b == '\n') break;
                    if (b != '\r') s.Append((char)b);
                }
                return s.ToString();
            }

            public void ReadExact(int n, MemoryStream copy)
            {
                while (n > 0)
                {
                    copy.WriteByte((byte)ReadByte()); n--;
                    int k = Math.Min(n, len - pos);
                    copy.Write(buffer, pos, k); pos += k; n -= k;
                }
            }

            public void Dispose() { if (stream != null) stream.Dispose(); tcp.Close(); }
        }

        static void NoLineBreaks(string s)
        {
            if (s.IndexOfAny(new[] { '\r', '\n', '\0' }) >= 0) throw new ArgumentException("Ungültiges Zeichen");
        }

        static string Quote(string s)
        {
            NoLineBreaks(s);
            return "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
        }

        byte[] Run(string cmd, byte[] literal, out string status)
        {
            string t = "a" + (++tag);
            MemoryStream all = new MemoryStream();
            imap.Write(t + " " + cmd + (literal == null ? "" : " {" + literal.Length + "}"));
            while (true)
            {
                string line = imap.ReadLine(all);
                if (literal != null && line.StartsWith("+"))
                {
                    imap.Write(literal); imap.Write("");
                    literal = null;
                    continue;
                }
                int open = line.EndsWith("}") ? line.LastIndexOf('{') : -1, n;
                if (open >= 0 && int.TryParse(line.Substring(open + 1, line.Length - open - 2), out n)) { imap.ReadExact(n, all); continue; }
                if (line.StartsWith(t + " ")) { status = line.Substring(t.Length + 1); return all.ToArray(); }
            }
        }

        void ConnectImap()
        {
            string status;
            imap = new Wire(ImapHost, 993, true);
            selected = null;
            imap.ReadLine(null);
            Run("LOGIN " + Quote(account.Mail) + " " + Quote(account.Password), null, out status);
            if (!status.StartsWith("OK")) { CloseImap(); throw new LoginException("Apple hat die Anmeldung für Mail abgelehnt: " + status); }
        }

        void CloseImap() { if (imap != null) imap.Dispose(); imap = null; selected = null; }

        // Fuehrt einen Befehl im angegebenen Ordner aus und liefert die komplette Antwort.
        public byte[] Imap(string folder, string cmd, byte[] literal)
        {
            NoLineBreaks(cmd);
            lock (gate)
            {
                for (int attempt = 0; ; attempt++)
                {
                    bool reused = imap != null;
                    try
                    {
                        string status;
                        if (imap == null) ConnectImap();
                        if (!string.IsNullOrEmpty(folder) && folder != selected)
                        {
                            selected = null;
                            string opened = Latin1.GetString(Run("SELECT " + Quote(folder), null, out status));
                            if (!status.StartsWith("OK")) throw new InvalidOperationException("Ordner nicht verfügbar: " + status);
                            selected = folder;
                            if (folder == "INBOX") { Validity = Number(opened, "UIDVALIDITY"); UidNext = Number(opened, "UIDNEXT"); }
                        }
                        return Run(cmd, literal, out status);
                    }
                    catch (IOException)
                    {
                        CloseImap();
                        // Server trennen ruhende Verbindungen; nur ungefaehrliche Befehle wiederholen.
                        if (!reused || attempt > 0 || cmd.StartsWith("APPEND")) throw;
                    }
                }
            }
        }

        static long Number(string reply, string key)
        {
            System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(reply, @"\[" + key + @" (\d{1,18})\]");
            return m.Success ? long.Parse(m.Groups[1].Value) : 0;
        }

        public int Unseen() { return UnseenIds().Count; }

        public List<long> UnseenIds()
        {
            List<long> ids = new List<long>();
            foreach (string line in Latin1.GetString(Imap("INBOX", "UID SEARCH UNSEEN UNDELETED", null)).Split('\n'))
                if (line.StartsWith("* SEARCH")) foreach (string id in line.Substring(8).Split(new[] { ' ', '\r' }, StringSplitOptions.RemoveEmptyEntries)) ids.Add(long.Parse(id));
            return ids;
        }

        static string Expect(Wire w, char code, string what)
        {
            string line;
            do line = w.ReadLine(null); while (line.Length > 3 && line[3] == '-');
            if (line.Length == 0 || line[0] != code) throw new InvalidOperationException(what + ": " + line);
            return line;
        }

        public void Smtp(string from, IEnumerable<string> to, byte[] data)
        {
            using (Wire w = new Wire(SmtpHost, 587, false))
            {
                Expect(w, '2', "Postausgang nicht erreichbar");
                w.Write("EHLO clouddeck"); Expect(w, '2', "EHLO");
#if !TEST
                w.Write("STARTTLS"); Expect(w, '2', "Verschlüsselung nicht möglich");
                w.StartTls(SmtpHost);
                w.Write("EHLO clouddeck"); Expect(w, '2', "EHLO");
#endif
                w.Write("AUTH PLAIN " + Convert.ToBase64String(Encoding.UTF8.GetBytes("\0" + account.Mail + "\0" + account.Password)));
                Expect(w, '2', "Anmeldung am Postausgang abgelehnt");
                NoLineBreaks(from);
                w.Write("MAIL FROM:<" + from + ">"); Expect(w, '2', "Absender abgelehnt");
                foreach (string r in to)
                {
                    NoLineBreaks(r);
                    w.Write("RCPT TO:<" + r + ">"); Expect(w, '2', "Empfänger " + r + " abgelehnt");
                }
                w.Write("DATA"); Expect(w, '3', "Senden abgelehnt");
                MemoryStream m = new MemoryStream();
                bool lineStart = true;
                foreach (byte b in data)
                {
                    if (lineStart && b == '.') m.WriteByte((byte)'.');
                    m.WriteByte(b);
                    lineStart = b == '\n';
                }
                w.Write(m.ToArray());
                w.Write(lineStart ? "." : "\r\n."); Expect(w, '2', "Senden abgelehnt");
                w.Write("QUIT");
            }
        }

        public HttpResult Http(string method, string url, IDictionary<string, object> headers, byte[] body)
        {
            Uri u = new Uri(url);
            if (u.Scheme != "https" || !u.IsDefaultPort || !u.Host.EndsWith(".icloud.com", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Adresse nicht erlaubt: " + u.Host);
#if TEST
            HttpWebRequest r = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + (443 + int.Parse(Environment.GetEnvironmentVariable("CLOUDDECK_TESTBASIS") ?? "20000")) + u.PathAndQuery);
#else
            HttpWebRequest r = (HttpWebRequest)WebRequest.Create(u);
#endif
            r.Method = method;
            r.Proxy = null; // wie IMAP direkt verbinden; die Suche nach einem Proxy kostet beim ersten Mal Sekunden
            r.AutomaticDecompression = DecompressionMethods.GZip;
            r.AllowAutoRedirect = false; // Weiterleitungen folgt die Oberflaeche, damit der Host erneut geprueft wird
            r.UserAgent = "CloudDeck/1.1";
            r.Timeout = r.ReadWriteTimeout = 60000;
            r.Headers["Authorization"] = "Basic " + Convert.ToBase64String(Encoding.UTF8.GetBytes(account.AppleId + ":" + account.Password));
            foreach (KeyValuePair<string, object> h in headers)
                if (h.Key == "Content-Type") r.ContentType = (string)h.Value;
                else r.Headers[h.Key] = (string)h.Value;
            if (body.Length > 0) using (Stream s = r.GetRequestStream()) s.Write(body, 0, body.Length);
            HttpWebResponse res;
            try { res = (HttpWebResponse)r.GetResponse(); }
            catch (WebException e) { res = e.Response as HttpWebResponse; if (res == null) throw new IOException(e.Message, e); }
            using (res)
            using (Stream s = res.GetResponseStream())
            {
                MemoryStream m = new MemoryStream();
                s.CopyTo(m);
                return new HttpResult { Status = (int)res.StatusCode, Location = res.Headers["Location"], ETag = res.Headers["ETag"], Body = m.ToArray() };
            }
        }

        public void Close() { lock (gate) CloseImap(); }
    }
}
