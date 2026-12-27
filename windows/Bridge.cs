// Verbindet die lokale Oberflaeche (ui/) mit Net.cs und zeigt die Zahl neuer Mails an.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace CloudDeck
{
    static class Local
    {
        public const string Host = "clouddeck.example", Origin = "https://" + Host + "/";
        public static bool Is(string url) { return url != null && url.StartsWith(Origin, StringComparison.OrdinalIgnoreCase); }
    }

    class Bridge
    {
        readonly string dir;
        readonly Form owner;
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        Account account;
        Net net;
        bool polling;
        public Action<int> UnreadChanged = delegate { };
        public Action<CoreWebView2> AccountChanged = delegate { };
        public Action<string> OpenWeb = delegate { }, OpenMap = delegate { };
        public Action<List<Preview>, int> Arrived = delegate { };
        public long Wanted; // Mail, deren Meldung angeklickt wurde
        public string Create; // Ansicht, in der gleich etwas Neues angelegt werden soll
        public string WantedText; // oder: auf der iCloud-Startseite angeklickte Mail, siehe ui/icloud.js
        long last = -1, validity;
        string Quiet { get { return Path.Combine(dir, "meldungen-aus"); } }

        public Bridge(string dir, Form owner)
        {
            this.dir = dir; this.owner = owner;
            Stand.DropOld(dir);
            Use(Account.Load(dir));
        }

        void Use(Account a)
        {
            if (net != null) { Net old = net; Task.Run(delegate { old.Close(); }); }
            account = a; last = -1;
            net = a == null ? null : new Net(a);
        }

        public void Forget()
        {
            Account.Delete(dir);
            Use(null);
            Stand.Clear(dir);
            UnreadChanged(0);
        }

        public async void Poll()
        {
            if (net == null || polling) return;
            polling = true;
            Net n = net;
            try
            {
                List<long> ids = await Task.Run(delegate { return n.UnseenIds(); });
                if (n != net) return;
                UnreadChanged(ids.Count);
                // Beim ersten Mal (oder wenn Apple die Nummern neu vergibt) nur merken, nicht alles Alte melden.
                if (last < 0 || validity != n.Validity) { validity = n.Validity; last = Math.Max(n.UidNext - 1, ids.DefaultIfEmpty(0).Max()); return; }
                List<long> fresh = ids.Where(delegate(long u) { return u > last; }).OrderByDescending(delegate(long u) { return u; }).ToList();
                if (fresh.Count == 0) return;
                if (!File.Exists(Quiet))
                {
                    string cmd = "UID FETCH " + string.Join(",", fresh.Take(3)) + " " + Preview.What;
                    List<Preview> mails = await Task.Run(delegate { return Preview.Parse(n.Imap("INBOX", cmd, null)); });
                    if (n != net) return;
                    if (mails.Count > 0) Arrived(mails.OrderByDescending(delegate(Preview p) { return p.Uid; }).ToList(), fresh.Count);
                }
                last = fresh[0];
            }
            catch (Exception ex) { Debug.WriteLine(ex.Message); } // offline: letzte Zahl stehen lassen
            finally { polling = false; }
        }

        public async void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            // Nur die mitgelieferte Oberflaeche darf Befehle geben, nie eine Webseite.
            if (!Local.Is(e.Source)) return;
            CoreWebView2 core = (CoreWebView2)sender;
            Dictionary<string, object> reply = new Dictionary<string, object>();
            try
            {
                Dictionary<string, object> m = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                reply["id"] = m["id"];
                reply["result"] = await Run((string)m["op"], (Dictionary<string, object>)m["args"], core);
                reply["ok"] = true;
            }
            catch (Exception ex)
            {
                AggregateException many = ex as AggregateException;
                Exception real = many != null ? many.GetBaseException() : ex;
                reply["ok"] = false;
                reply["error"] = real is IOException || real is System.Net.Sockets.SocketException ? "Keine Verbindung zu iCloud: " + real.Message : real.Message;
                reply["login"] = real is LoginException;
            }
            try { core.PostWebMessageAsJson(json.Serialize(reply)); }
            catch (Exception ex) { Debug.WriteLine(ex.Message); } // Fenster inzwischen geschlossen
        }

        static byte[] Bytes(object b64) { return b64 == null ? null : Convert.FromBase64String((string)b64); }

        async Task<object> Run(string op, Dictionary<string, object> a, CoreWebView2 core)
        {
            switch (op)
            {
                case "account":
                    return account == null ? null : new { appleId = account.AppleId, mail = account.Mail, name = account.Name };
                case "login":
                    Account neu = new Account { AppleId = Clean(a["appleId"]), Mail = Clean(a["mail"]), Name = Clean(a["name"]), Password = Clean(a["password"]) };
                    await Task.Run(delegate { Net test = new Net(neu); try { test.Imap("INBOX", "NOOP", null); } finally { test.Close(); } });
                    neu.Save(dir); Use(neu); Stand.Clear(dir); AccountChanged(core); Poll();
                    return true;
                case "wanted": long uid = Wanted; string text = WantedText; Wanted = 0; WantedText = null; if (uid == 0 && text != null) return text; return uid;
                case "create": bool now = Create != null && Create == (string)a["view"]; if (now) Create = null; return now;
                case "push":
                    if (a.ContainsKey("on")) { if ((bool)a["on"]) File.Delete(Quiet); else File.WriteAllText(Quiet, ""); }
                    return new { on = !File.Exists(Quiet) };
                case "logout": Forget(); AccountChanged(core); return true;
                case "map": OpenMap((string)a["query"]); return true;
                case "web": OpenWeb((string)a["service"]); return true;
                case "open": Hosts.OpenExternally((string)a["url"]); return true;
                case "save": return Save((string)a["name"], Bytes(a["data"]));
            }
            if (op == "stand")
            {
                // Gemerkter Stand der Ansichten; gehoert immer zum angemeldeten Konto.
                if (account == null || account.Mail != (string)a["mail"]) return null;
                string key = (string)a["key"];
                if (a.ContainsKey("text")) { string text = (string)a["text"]; Account mine = account; await Task.Run(delegate { Stand.Save(dir, key, text, delegate { return account == mine; }); }); return true; }
                return await Task.Run(delegate { return Stand.Load(dir, key); });
            }
            Net n = net;
            if (n == null) throw new LoginException("Bitte zuerst verbinden.");
            switch (op)
            {
                case "badge": int c = await Task.Run(delegate { return n.Unseen(); }); if (n == net) UnreadChanged(c); return c;
                case "imap": return Convert.ToBase64String(await Task.Run(delegate { return n.Imap((string)a["folder"], (string)a["cmd"], Bytes(a["literal"])); }));
                case "smtp":
                    List<string> to = ((IEnumerable)a["to"]).Cast<string>().ToList();
                    await Task.Run(delegate { n.Smtp((string)a["from"], to, Bytes(a["data"])); });
                    return true;
                case "http":
                    HttpResult r = await Task.Run(delegate { return n.Http((string)a["method"], (string)a["url"], (Dictionary<string, object>)a["headers"], Bytes(a["body"])); });
                    return new { status = r.Status, location = r.Location, etag = r.ETag, body = Convert.ToBase64String(r.Body) };
            }
            throw new InvalidOperationException("Unbekannter Befehl");
        }

        static string Clean(object s) { return ((string)s).Replace("\r", "").Replace("\n", "").Trim(); }

        bool Save(string name, byte[] data)
        {
            foreach (char c in Path.GetInvalidFileNameChars()) name = name.Replace(c, '_');
            using (SaveFileDialog d = new SaveFileDialog { FileName = name, Filter = "Alle Dateien|*.*", OverwritePrompt = true })
            {
                if (d.ShowDialog(owner) != DialogResult.OK) return false;
                File.WriteAllBytes(d.FileName, data);
                MarkAsDownloaded(d.FileName);
                return true;
            }
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFile(string n, uint access, uint share, IntPtr sec, uint mode, uint flags, IntPtr t);

        // Wie ein Browser: Windows warnt dann vor ausfuehrbaren Anhaengen.
        public static void MarkAsDownloaded(string file)
        {
            using (var h = CreateFile(file + ":Zone.Identifier", 0x40000000, 0, IntPtr.Zero, 2, 0x80, IntPtr.Zero))
            {
                if (h.IsInvalid) return; // Dateisystem ohne diese Funktion, z. B. USB-Stick
                using (StreamWriter w = new StreamWriter(new FileStream(h, FileAccess.Write))) w.Write("[ZoneTransfer]\r\nZoneId=3\r\n");
            }
        }
    }

    // Zuletzt gesehene Listen, damit Ansichten sofort erscheinen. Verschluesselt fuer dieses Windows-Benutzerkonto.
    static class Stand
    {
        static readonly object gate = new object();
        static string Folder(string dir) { return Path.Combine(dir, "stand"); }
        static string FileOf(string dir, string key)
        {
            if (key.Length == 0 || !key.All(delegate(char c) { return c == '-' || (c >= 'a' && c <= 'z'); })) throw new ArgumentException("Ungültiger Name");
            return Path.Combine(Folder(dir), key + ".bin");
        }

        public static void Save(string dir, string key, string text, Func<bool> valid)
        {
            string file = FileOf(dir, key);
            byte[] data = ProtectedData.Protect(Encoding.UTF8.GetBytes(text), null, DataProtectionScope.CurrentUser);
            lock (gate)
            {
                if (!valid()) return; // Konto inzwischen getrennt
                Directory.CreateDirectory(Folder(dir));
                File.WriteAllBytes(file + ".neu", data);
                File.Delete(file);
                File.Move(file + ".neu", file);
            }
        }

        public static string Load(string dir, string key)
        {
            string file = FileOf(dir, key);
            lock (gate)
            {
                if (!File.Exists(file)) return null;
                try { return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(file), null, DataProtectionScope.CurrentUser)); }
                catch (CryptographicException) { File.Delete(file); return null; } // beschaedigt: neu laden
            }
        }

        // Unverschluesselter Stand aus Version 1.6; vor dem Start des Browsers entfernen.
        public static void DropOld(string dir)
        {
            string old = Path.Combine(dir, @"Profil\EBWebView\Default\IndexedDB\https_clouddeck.example_0.indexeddb.leveldb");
            try { if (Directory.Exists(old)) Directory.Delete(old, true); }
            catch (IOException ex) { Debug.WriteLine(ex.Message); } // noch in Benutzung: beim naechsten Start
            catch (UnauthorizedAccessException ex) { Debug.WriteLine(ex.Message); }
        }

        public static void Clear(string dir) { lock (gate) if (Directory.Exists(Folder(dir))) Directory.Delete(Folder(dir), true); }
    }

    // Zahl auf dem Symbol in der Taskleiste und neben der Uhr.
    class UnreadBadge
    {
        [ComImport, Guid("ea1afb91-9e28-4b86-90e9-9e9f8a5eefaf"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface ITaskbarList3
        {
            void HrInit(); void AddTab(IntPtr h); void DeleteTab(IntPtr h); void ActivateTab(IntPtr h); void SetActiveAlt(IntPtr h);
            void MarkFullscreenWindow(IntPtr h, bool f);
            void SetProgressValue(IntPtr h, ulong a, ulong b); void SetProgressState(IntPtr h, int s);
            void RegisterTab(IntPtr a, IntPtr b); void UnregisterTab(IntPtr a); void SetTabOrder(IntPtr a, IntPtr b); void SetTabActive(IntPtr a, IntPtr b, uint f);
            void ThumbBarAddButtons(IntPtr h, uint c, IntPtr b); void ThumbBarUpdateButtons(IntPtr h, uint c, IntPtr b); void ThumbBarSetImageList(IntPtr h, IntPtr i);
            void SetOverlayIcon(IntPtr h, IntPtr icon, [MarshalAs(UnmanagedType.LPWStr)] string text);
        }
        [ComImport, Guid("56fdf344-fd6d-11d0-958a-006097c9a090")] class TaskbarList { }
        [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);

        readonly ITaskbarList3 taskbar = (ITaskbarList3)new TaskbarList();
        IntPtr trayHandle;
        public UnreadBadge() { taskbar.HrInit(); }
        public static string Label(int n) { return n > 99 ? "99+" : n.ToString(); }

        public static void DrawPill(Graphics g, RectangleF r, string text)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias;
            using (GraphicsPath p = new GraphicsPath())
            using (Brush red = new SolidBrush(Color.FromArgb(215, 32, 28)))
            {
                float d = r.Height;
                p.AddArc(r.X, r.Y, d, d, 90, 180); p.AddArc(r.Right - d, r.Y, d, d, 270, 180); p.CloseFigure();
                g.FillPath(red, p);
            }
            using (GraphicsPath t = new GraphicsPath())
            using (FontFamily f = new FontFamily("Segoe UI"))
            {
                t.AddString(text, f, (int)FontStyle.Bold, 100, PointF.Empty, StringFormat.GenericTypographic);
                RectangleF b = t.GetBounds();
                float k = Math.Min((r.Width - r.Height * 0.3f) / b.Width, r.Height * 0.62f / b.Height);
                using (Matrix m = new Matrix())
                {
                    m.Translate(r.X + r.Width / 2, r.Y + r.Height / 2); m.Scale(k, k); m.Translate(-b.X - b.Width / 2, -b.Y - b.Height / 2);
                    t.Transform(m);
                }
                g.FillPath(Brushes.White, t);
            }
        }

        public void ShowOnTaskbar(IntPtr window, int n)
        {
            if (n == 0) { taskbar.SetOverlayIcon(window, IntPtr.Zero, ""); return; }
            using (Bitmap b = new Bitmap(32, 32))
            {
                using (Graphics g = Graphics.FromImage(b)) DrawPill(g, new RectangleF(0, n > 99 ? 5 : 1, 32, n > 99 ? 22 : 30), Label(n));
                IntPtr h = b.GetHicon();
                try { taskbar.SetOverlayIcon(window, h, n + " neue E-Mails"); } finally { DestroyIcon(h); }
            }
        }

        public void ShowInTray(NotifyIcon tray, Icon plain, int n)
        {
            IntPtr old = trayHandle;
            trayHandle = IntPtr.Zero;
            if (n == 0) { tray.Icon = plain; tray.Text = "CloudDeck"; }
            else
                using (Bitmap b = new Bitmap(32, 32))
                {
                    using (Graphics g = Graphics.FromImage(b))
                    {
                        g.DrawIcon(plain, new Rectangle(0, 0, 32, 32));
                        DrawPill(g, n < 10 ? new RectangleF(9, 9, 23, 23) : new RectangleF(0, 10, 32, 22), Label(n));
                    }
                    trayHandle = b.GetHicon();
                    tray.Icon = Icon.FromHandle(trayHandle);
                    tray.Text = "CloudDeck – " + n + (n == 1 ? " neue E-Mail" : " neue E-Mails");
                }
            if (old != IntPtr.Zero) DestroyIcon(old);
        }
    }
}
