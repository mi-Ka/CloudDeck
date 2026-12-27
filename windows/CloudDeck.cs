// CloudDeck - zeigt das originale iCloud.com in einem eigenen Fenster mit dauerhaftem Profil.
// Bewusst C#-5-Syntax: laesst sich mit dem in Windows enthaltenen csc.exe bauen (siehe build.ps1).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

[assembly: AssemblyTitle("CloudDeck")]
[assembly: AssemblyProduct("CloudDeck")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: TargetFramework(".NETFramework,Version=v4.8")]

namespace CloudDeck
{
    class Service
    {
        public readonly string Name, Path, Glyph, App;
        readonly string web;
        public string Next; // einmaliges Ziel beim naechsten Oeffnen
        public WebView2 View;
        public RailButton Button;
        public Service(string name, string path, int glyph, string app = null, string web = null)
        {
            Name = name; Path = path; App = app; this.web = web; Glyph = char.ConvertFromUtf32(glyph);
        }
        public string WebUrl { get { return web ?? "https://www.icloud.com/" + Path; } }
        // Mail, Kalender und Kontakte laufen in der eigenen Oberflaeche mit App-Passwort.
        public string Url { get { return App == null ? WebUrl : Local.Origin + "index.html#" + App; } }
    }

    static class Hosts
    {
        static readonly string[] Own = { "icloud.com", "apple.com", "icloud-content.com", "icloud.com.cn", "apple.com.cn" };

        // Nur Apple-Adressen duerfen im Fenster mit der angemeldeten Sitzung laden.
        public static bool IsApple(string url)
        {
            Uri u;
            if (!Uri.TryCreate(url, UriKind.Absolute, out u)) return false;
            if (u.Scheme == "about" || u.Scheme == "blob") return true;
            if (u.Scheme != "https") return false;
            foreach (string h in Own)
                if (u.Host == h || u.Host.EndsWith("." + h, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        // Fuehrt die Adresse zu einem Dienst, den CloudDeck selbst anzeigt? Liefert mail, calendar, contacts oder null.
        public static string LocalApp(string url)
        {
            Uri u;
            if (!Uri.TryCreate(url, UriKind.Absolute, out u) || u.Scheme != "https") return null;
            if (u.Host != "icloud.com" && u.Host != "www.icloud.com" && u.Host != "www.icloud.com.cn") return null;
            string first = u.AbsolutePath.Trim('/').Split('/')[0].ToLowerInvariant();
            return first == "mail" || first == "calendar" || first == "contacts" ? first : null;
        }

        public static void OpenExternally(string url)
        {
            Uri u;
            if (!Uri.TryCreate(url, UriKind.Absolute, out u)) return;
            if (u.Scheme != "https" && u.Scheme != "http" && u.Scheme != "mailto" && u.Scheme != "tel") return;
            try { Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); }
            catch (Exception ex) { Debug.WriteLine(ex); }
        }
    }

    static class Theme
    {
        public static bool Dark;
        public static Color Rail { get { return Dark ? Color.FromArgb(28, 28, 30) : Color.FromArgb(242, 242, 247); } }
        public static Color Text { get { return Dark ? Color.FromArgb(235, 235, 240) : Color.FromArgb(44, 44, 50); } }
        public static Color Accent { get { return Dark ? Color.FromArgb(64, 156, 255) : Color.FromArgb(0, 98, 204); } }
        public static Color Hover { get { return Dark ? Color.FromArgb(48, 48, 52) : Color.FromArgb(226, 226, 233); } }
        public static Color Selected { get { return Dark ? Color.FromArgb(38, 56, 80) : Color.FromArgb(212, 229, 250); } }

        public static void Read()
        {
            object v = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1);
            Dark = v is int && (int)v == 0;
        }
    }

    class RailButton : Button
    {
        public string Glyph;
        public bool Selected;
        public int Count;
        bool hover;
        static readonly string IconFont = HasFont("Segoe Fluent Icons") ? "Segoe Fluent Icons" : "Segoe MDL2 Assets";

        static bool HasFont(string name)
        {
            using (Font f = new Font(name, 10)) return f.Name == name;
        }

        public RailButton()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            float s = DeviceDpi / 96f;
            g.Clear(Theme.Rail);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            RectangleF r = new RectangleF(5 * s, 2 * s, Width - 10 * s, Height - 4 * s);
            using (GraphicsPath p = Round(r, 9 * s))
            {
                if (Selected || hover)
                    using (Brush b = new SolidBrush(Selected ? Theme.Selected : Theme.Hover)) g.FillPath(b, p);
                if (Focused && ShowFocusCues)
                    using (Pen pen = new Pen(Theme.Accent, 2 * s)) g.DrawPath(pen, p);
            }
            Color c = Selected ? Theme.Accent : Theme.Text;
            bool label = Height >= 44 * s;
            using (Font icon = new Font(IconFont, 20 * s, GraphicsUnit.Pixel))
            using (Font text = new Font("Segoe UI", 11 * s, GraphicsUnit.Pixel))
            {
                const TextFormatFlags F = TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine;
                int labelH = label ? (int)(17 * s) : 0;
                int pad = label ? (int)(5 * s) : 0;
                TextRenderer.DrawText(g, Glyph, icon, new Rectangle(0, pad, Width, Height - labelH - 2 * pad), c, F);
                if (label)
                    TextRenderer.DrawText(g, Text, text, new Rectangle(0, Height - labelH - pad, Width, labelH), c, F);
            }
            if (Count > 0)
            {
                string n = UnreadBadge.Label(Count);
                UnreadBadge.DrawPill(g, new RectangleF(Width / 2f + 5 * s, 4 * s, (n.Length == 1 ? 17 : n.Length == 2 ? 23 : 30) * s, 17 * s), n);
            }
        }

        static GraphicsPath Round(RectangleF r, float rad)
        {
            GraphicsPath p = new GraphicsPath();
            float d = rad * 2;
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }
    }

    // Fenster, die iCloud selbst oeffnet (z. B. Pages-Dokumente oder eine neue Mail).
    class PopupForm : Form
    {
        public readonly WebView2 View = new WebView2();
        public PopupForm(Icon icon)
        {
            Text = "CloudDeck"; Icon = icon;
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1100 * DeviceDpi / 96, 780 * DeviceDpi / 96);
            View.Dock = DockStyle.Fill;
            Controls.Add(View);
        }
        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Native.DarkTitle(Handle, Theme.Dark);
        }
    }

    static class Native
    {
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int size);
        [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, int m, IntPtr w, IntPtr l);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int RegisterWindowMessage(string s);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
        public static void DarkTitle(IntPtr h, bool dark)
        {
            int v = dark ? 1 : 0;
            DwmSetWindowAttribute(h, 20, ref v, 4);
        }
    }

    class MainForm : Form
    {
        readonly string dataDir;
        readonly int showMessage;
        readonly List<Service> services = new List<Service>
        {
            new Service("Start", "", 0xE80F),
            new Service("Mail", "mail/", 0xE715, "mail"),
            new Service("Fotos", "photos/", 0xE91B),
            new Service("Drive", "iclouddrive/", 0xE8B7),
            new Service("Notizen", "notes/", 0xE70B),
            new Service("Kalender", "calendar/", 0xE787, "calendar"),
            new Service("Kontakte", "contacts/", 0xE77B, "contacts"),
            new Service("Erinnerung", "reminders/", 0xE73A),
            new Service("Wo ist?", "find/", 0xE707),
            new Service("Karten", "karten/", 0xE81E, null, Maps),
            new Service("Pages", "pages/", 0xE8A5),
            new Service("Numbers", "numbers/", 0xE9D2),
            new Service("Keynote", "keynote/", 0xE786)
        };
        // Apples Karten im Web: ohne Anmeldung und ohne API-Schluessel.
        const string Maps = "https://maps.apple.com/";
        readonly Panel rail = new Panel();
        readonly Panel content = new Panel();
        readonly RailButton reload = new RailButton();
        readonly NotifyIcon tray = new NotifyIcon();
        readonly Bridge bridge;
        readonly Session session;
        readonly UnreadBadge badge = new UnreadBadge();
        readonly System.Windows.Forms.Timer poll = new System.Windows.Forms.Timer { Interval = 60000 };
        int unread;
        Task<CoreWebView2Environment> environment;
        Service current;
        bool quitting, hintShown;
        long tipMail;

        static readonly int TaskbarButtonCreated = Native.RegisterWindowMessage("TaskbarButtonCreated");
        string StateFile { get { return Path.Combine(dataDir, "fenster.txt"); } }

        public MainForm(string dataDir, int showMessage)
        {
            this.dataDir = dataDir;
            this.showMessage = showMessage;
            session = new Session(dataDir);
            bridge = new Bridge(dataDir, this) { UnreadChanged = ShowUnread, AccountChanged = ReloadLocalViews, OpenWeb = OpenOnWeb, OpenMap = OpenOnMap, Arrived = Announce };
#if TEST
            poll.Interval = 2000;
#endif
            tray.BalloonTipClicked += delegate { long uid = tipMail; tipMail = 0; if (uid != 0) OpenMail(uid); else ShowWindow(); };
            poll.Tick += delegate
            {
                bridge.Poll();
                SaveSession();
#if TEST
                string quit = Path.Combine(dataDir, "beenden"), leave = Path.Combine(dataDir, "abmelden");
                if (File.Exists(quit)) { File.Delete(quit); Quit(); }
                if (File.Exists(leave)) { File.Delete(leave); BeginInvoke((Action)async delegate { await SignOut(); }); }
#endif
            };
            Theme.Read();
            Text = "CloudDeck";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            KeyPreview = true;
            StartPosition = FormStartPosition.CenterScreen;
            float s = DeviceDpi / 96f;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            MinimumSize = new Size((int)(640 * s), (int)(520 * s));
            Size = new Size(Math.Min((int)(1320 * s), wa.Width), Math.Min((int)(860 * s), wa.Height));

            content.Dock = DockStyle.Fill;
            rail.Dock = DockStyle.Left;
            Controls.Add(content);
            Controls.Add(rail);

            foreach (Service svc in services)
            {
                Service target = svc;
                RailButton b = new RailButton { Text = svc.Name, AccessibleName = svc.Name, Glyph = svc.Glyph };
                b.Click += delegate { Select(target); };
                svc.Button = b;
                rail.Controls.Add(b);
            }
            reload.Text = "Neu laden"; reload.AccessibleName = "Neu laden"; reload.Glyph = char.ConvertFromUtf32(0xE72C);
            reload.Click += delegate { Reload(); };
            rail.Controls.Add(reload);
            rail.Layout += delegate { LayoutRail(); };
            ApplyTheme();

            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Items.Add("Öffnen", null, delegate { ShowWindow(); });
            menu.Items.Add("Abmelden und lokale Daten löschen …", null, async delegate { await SignOut(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Beenden", null, delegate { Quit(); });
            tray.Icon = Icon; tray.Text = "CloudDeck"; tray.ContextMenuStrip = menu; tray.Visible = true;
            tray.MouseClick += delegate(object o, MouseEventArgs e) { if (e.Button == MouseButtons.Left) ShowWindow(); };

            SystemEvents.UserPreferenceChanged += OnPreferenceChanged;
            KeyDown += OnKeys;
        }

        void OnPreferenceChanged(object sender, UserPreferenceChangedEventArgs e)
        {
            if (e.Category != UserPreferenceCategory.General || IsDisposed) return;
            Theme.Read();
            ApplyTheme();
        }

        void ApplyTheme()
        {
            rail.BackColor = Theme.Rail;
            content.BackColor = Theme.Rail;
            if (IsHandleCreated) Native.DarkTitle(Handle, Theme.Dark);
            rail.Invalidate(true);
        }

        void LayoutRail()
        {
            float s = DeviceDpi / 96f;
            rail.Width = (int)(80 * s);
            int top = (int)(6 * s);
            int h = Math.Min((int)(56 * s), (rail.Height - 2 * top) / (services.Count + 1));
            for (int i = 0; i < services.Count; i++)
                services[i].Button.SetBounds(0, top + i * h, rail.Width, h);
            reload.SetBounds(0, rail.Height - top - h, rail.Width, h);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Native.DarkTitle(Handle, Theme.Dark);
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            Service start = services[0];
            try
            {
                string[] v = File.Exists(StateFile) ? File.ReadAllText(StateFile).Split(';') : new string[0];
                if (v.Length == 6)
                {
                    Rectangle r = new Rectangle(int.Parse(v[0]), int.Parse(v[1]), int.Parse(v[2]), int.Parse(v[3]));
                    if (Screen.FromRectangle(r).WorkingArea.IntersectsWith(r)) Bounds = r;
                    if (v[4] == "1") WindowState = FormWindowState.Maximized;
                    Service last = services.Find(delegate(Service x) { return x.Path == v[5]; });
                    if (last != null) start = last;
                }
            }
            catch (Exception ex) { Debug.WriteLine(ex); }
            Select(start);
            poll.Start();
            bridge.Poll();
        }

        void ShowUnread(int n)
        {
            Service mail = services.Find(delegate(Service x) { return x.App == "mail"; });
            unread = n;
            mail.Button.Count = n;
            mail.Button.AccessibleName = n == 0 ? "Mail" : "Mail, " + n + " neue";
            mail.Button.Invalidate();
            badge.ShowInTray(tray, Icon, n);
            badge.ShowOnTaskbar(Handle, n);
        }

        void Announce(List<Preview> mails, int count)
        {
            // Wer die Mail-Liste gerade vor sich hat, sieht neue Mails dort.
            if (Form.ActiveForm == this && current != null && current.App == "mail") return;
            Preview m = mails[0];
            string title = count == 1 ? (m.From.Length == 0 ? "Neue E-Mail" : m.From) : count + " neue E-Mails", text = m.Subject.Length == 0 ? "Kein Betreff" : m.Subject;
            if (count == 1) text += m.Text.Length == 0 ? "" : "\n" + m.Text;
            else text = string.Join("\n", mails.ConvertAll(delegate(Preview p) { return Preview.Cut(p.From + ": " + p.Subject, 78); }));
            tipMail = m.Uid;
#if TEST
            File.AppendAllText(Path.Combine(dataDir, "meldung.log"), title + "|" + text + "\n");
            OpenMail(m.Uid);
#else
            tray.ShowBalloonTip(8000, Preview.Cut(title, 60), Preview.Cut(text, 250), ToolTipIcon.None);
#endif
        }

        void OpenMail(long uid)
        {
            bridge.Wanted = uid; bridge.WantedText = null;
            ShowWindow();
            ShowWanted("mail", "window.__openMail&&__openMail()");
        }

        void ShowWanted(string app, string script)
        {
            Service mail = services.Find(delegate(Service x) { return x.App == app; });
            Select(mail);
            if (mail.View == null || mail.View.CoreWebView2 == null) return; // fragt nach dem Laden selbst
            if (Local.Is(mail.View.CoreWebView2.Source)) mail.View.CoreWebView2.ExecuteScriptAsync(script);
            else mail.View.CoreWebView2.Navigate(mail.Url);
        }

        void ReloadLocalViews(CoreWebView2 except)
        {
            foreach (Service x in services)
                if (x.App != null && x.View != null && x.View.CoreWebView2 != null && x.View.CoreWebView2 != except && Local.Is(x.View.CoreWebView2.Source))
                    x.View.CoreWebView2.Reload();
        }

        void OpenOnWeb(string app)
        {
            Service x = services.Find(delegate(Service y) { return y.App == app; });
            if (x != null && x.View != null) x.View.CoreWebView2.Navigate(x.WebUrl);
        }

        void OpenOnMap(string query)
        {
            Service x = services.Find(delegate(Service y) { return y.Name == "Karten"; });
            x.Next = Maps + "search?query=" + Uri.EscapeDataString(query);
            Select(x);
            if (x.View != null && x.View.CoreWebView2 != null && x.Next != null) { x.View.CoreWebView2.Navigate(x.Next); x.Next = null; }
        }

        Task<CoreWebView2Environment> Env()
        {
            if (environment == null)
                environment = CoreWebView2Environment.CreateAsync(null, Path.Combine(dataDir, "Profil"),
                    new CoreWebView2EnvironmentOptions(null, "de-DE"));
            return environment;
        }

        Task SaveSession()
        {
            Service x = services.Find(delegate(Service y) { return y.View != null && y.View.CoreWebView2 != null; });
            return x == null ? Task.FromResult(0) : session.Save(x.View.CoreWebView2);
        }

        async void Quit()
        {
            if (quitting) return;
            quitting = true;
            poll.Stop();
            await Task.WhenAny(SaveSession(), Task.Delay(2000)); // haengt der Browser, trotzdem beenden
            if (!IsDisposed) Close();
        }

        async void Select(Service svc)
        {
            current = svc;
            foreach (Service x in services)
            {
                x.Button.Selected = x == svc;
                x.Button.Invalidate();
                if (x.View != null) x.View.Visible = x == svc;
            }
            Text = svc.Name + " – CloudDeck";
            if (svc.View != null) { svc.View.Focus(); return; }

            WebView2 view = new WebView2 { Dock = DockStyle.Fill };
            svc.View = view;
            content.Controls.Add(view);
            try
            {
                await view.EnsureCoreWebView2Async(await Env());
                await session.Restore(view.CoreWebView2);
                if (svc.App == null) await view.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(File.ReadAllText(Path.Combine(Application.StartupPath, "ui", "icloud.js")));
                Configure(view, svc.App, svc.App == null ? svc.WebUrl : svc.Url);
                if (svc.App != null)
                {
                    view.CoreWebView2.SetVirtualHostNameToFolderMapping(Local.Host, Path.Combine(Application.StartupPath, "ui"), CoreWebView2HostResourceAccessKind.DenyCors);
                    view.CoreWebView2.WebMessageReceived += bridge.Receive;
                }
                string target = svc.Next ?? svc.Url; svc.Next = null;
                if (svc.Name == "Karten")
                {
                    string locate = File.ReadAllText(Path.Combine(Application.StartupPath, "ui", "karten.js"));
                    bool start = false;
                    // Ohne gesuchten Ort beginnt die Karte beim eigenen Standort; WebView2 fragt vorher um Erlaubnis.
                    view.CoreWebView2.NavigationStarting += delegate(object o, CoreWebView2NavigationStartingEventArgs e) { start = e.Uri == Maps; };
                    view.CoreWebView2.NavigationCompleted += delegate(object o, CoreWebView2NavigationCompletedEventArgs e) { if (start && e.IsSuccess) view.CoreWebView2.ExecuteScriptAsync(locate); };
#if TEST
                    view.CoreWebView2.PermissionRequested += delegate(object o, CoreWebView2PermissionRequestedEventArgs e)
                    {
                        File.AppendAllText(Path.Combine(dataDir, "erlaubnis.log"), e.PermissionKind + " " + e.Uri + "\n");
                        e.State = CoreWebView2PermissionState.Deny; e.SavesInProfile = false;
                    };
#endif
                }
                view.CoreWebView2.Navigate(target);
            }
            catch (Exception ex)
            {
                if (IsDisposed || quitting) return;
                svc.View = null;
                environment = null; session.Reset();
                content.Controls.Remove(view);
                view.Dispose();
                MessageBox.Show(this, "Die Browser-Komponente (Microsoft Edge WebView2) konnte nicht gestartet werden.\n\n" + ex.Message,
                    "CloudDeck", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        // iCloud.com will Mail, Kalender oder Kontakte oeffnen: stattdessen die eigene Ansicht zeigen.
        async void ShowLocal(string app, CoreWebView2 from)
        {
            Service x = services.Find(delegate(Service y) { return y.App == app; });
            string pick = null;
            try { pick = new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<string>(await from.ExecuteScriptAsync("window.__cloudDeckPick?__cloudDeckPick():''")); }
            catch (Exception ex) { Debug.WriteLine(ex); } // dann eben nur die Ansicht
            if (IsDisposed || quitting) return;
            BeginInvoke((Action)delegate
            {
                if (IsDisposed || quitting) return;
                bridge.Create = pick == "create" ? app : null;
                if (pick == "create") { ShowWanted(app, "window.__create&&__create()"); return; }
                if (app != "mail" || string.IsNullOrEmpty(pick)) { Select(x); return; }
                bridge.Wanted = 0; bridge.WantedText = pick;
                ShowWanted(app, "window.__openMail&&__openMail()");
            });
        }

        // own: Dienst, der hier ausdruecklich online laufen darf (Zahnrad > "Auf iCloud.com oeffnen"). home: Rueckfallseite.
        void Configure(WebView2 view, string own, string home)
        {
            CoreWebView2 core = view.CoreWebView2;
            bool returning = false;
            // iCloud wechselt meist ohne neues Laden der Seite; dann meldet nur dieses Ereignis die neue Adresse.
            core.SourceChanged += async delegate
            {
                string app = Hosts.LocalApp(core.Source);
                if (app == null || app == own || returning) return;
                returning = true;
                if (view.Visible) ShowLocal(app, core);
                try
                {
                    await Task.Delay(50);
                    if (view.IsDisposed) return;
                    // Nur so lange warten, bis die Seite zurueck ist: Der naechste Klick kann sofort kommen.
                    for (int i = 0; i < 40; i++)
                    {
                        app = Hosts.LocalApp(core.Source);
                        if (app == null || app == own) return;
                        if (i % 10 == 0 && core.CanGoBack) core.GoBack();
                        await Task.Delay(50);
                        if (view.IsDisposed) return;
                    }
                    core.Navigate(home);
                }
                catch (Exception ex) { Debug.WriteLine(ex); }
                finally { returning = false; }
            };
            // Der Edge-Passwortspeicher liegt verschluesselt im Windows-Benutzerkonto;
            // falls Apple doch eine neue Anmeldung will, sind die Felder schon ausgefuellt.
            core.Settings.IsPasswordAutosaveEnabled = true;
            core.Settings.IsGeneralAutofillEnabled = true;
            core.Settings.IsStatusBarEnabled = false;
            core.NavigationStarting += delegate(object o, CoreWebView2NavigationStartingEventArgs e)
            {
                string app = Hosts.LocalApp(e.Uri);
                if (app != null && app != own)
                {
                    e.Cancel = true;
                    ShowLocal(app, core);
                    PopupForm popup = view.FindForm() as PopupForm;
                    if (popup != null && core.Source == "about:blank") popup.BeginInvoke((Action)popup.Close);
                    return;
                }
                if (Hosts.IsApple(e.Uri) || Local.Is(e.Uri)) return;
                e.Cancel = true;
                if (e.IsUserInitiated) Hosts.OpenExternally(e.Uri);
            };
            core.NewWindowRequested += delegate(object o, CoreWebView2NewWindowRequestedEventArgs e) { OnNewWindow(e, own, core); };
            core.FrameNavigationStarting += delegate(object o, CoreWebView2NavigationStartingEventArgs e)
            {
                // E-Mail-Inhalte duerfen in ihrem Rahmen keine anderen Seiten laden.
                if (Local.Is(core.Source) && !e.Uri.StartsWith("about:")) e.Cancel = true;
            };
            core.ProcessFailed += delegate(object o, CoreWebView2ProcessFailedEventArgs e)
            {
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                    BeginInvoke((Action)delegate { if (!view.IsDisposed) view.Reload(); });
                else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited && !quitting)
                    BeginInvoke((Action)ResetViews);
            };
            view.KeyDown += OnKeys;
        }

        async void OnNewWindow(CoreWebView2NewWindowRequestedEventArgs e, string own, CoreWebView2 from)
        {
            string app = Hosts.LocalApp(e.Uri);
            if (app != null && app != own) { e.Handled = true; ShowLocal(app, from); return; }
            if (!Hosts.IsApple(e.Uri))
            {
                e.Handled = true;
                if (e.IsUserInitiated) Hosts.OpenExternally(e.Uri);
                return;
            }
            CoreWebView2Deferral deferral = e.GetDeferral();
            PopupForm f = new PopupForm(Icon);
            try
            {
                f.Show();
                await f.View.EnsureCoreWebView2Async(await Env());
                Configure(f.View, own, services[0].WebUrl);
                f.View.CoreWebView2.WindowCloseRequested += delegate { f.Close(); };
                f.View.CoreWebView2.DocumentTitleChanged += delegate { f.Text = f.View.CoreWebView2.DocumentTitle; };
                e.NewWindow = f.View.CoreWebView2;
            }
            catch (Exception ex) { Debug.WriteLine(ex); f.Close(); }
            finally { e.Handled = true; deferral.Complete(); }
        }

        void Reload()
        {
            if (current == null) return;
            if (current.View == null) Select(current);
            else if (current.View.CoreWebView2 != null) current.View.CoreWebView2.Navigate(current.Url);
        }

        void ResetViews()
        {
            environment = null; session.Reset();
            foreach (Service x in services)
            {
                if (x.View == null) continue;
                content.Controls.Remove(x.View);
                x.View.Dispose();
                x.View = null;
            }
            Select(current);
        }

        async Task SignOut()
        {
            ShowWindow();
            if (MessageBox.Show(this, "Alle lokal gespeicherten Anmeldedaten, Cookies und Passwörter dieser App löschen, auch das App-Passwort?\n\nDeine Daten in iCloud bleiben unverändert.",
                "CloudDeck", MessageBoxButtons.OKCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.OK) return;
            if (current.View == null || current.View.CoreWebView2 == null) return;
            try
            {
                session.Forget();
                await current.View.CoreWebView2.Profile.ClearBrowsingDataAsync();
                bridge.Forget();
                ResetViews();
            }
            catch (Exception ex) { MessageBox.Show(this, "Löschen fehlgeschlagen: " + ex.Message, "CloudDeck"); }
        }

        void OnKeys(object sender, KeyEventArgs e)
        {
            int n = e.KeyCode - Keys.D1;
            if (e.Control && !e.Alt && !e.Shift && n >= 0 && n < 9) { Select(services[n]); e.Handled = true; }
            else if (e.KeyCode == Keys.F5) { Reload(); e.Handled = true; }
        }

        void ShowWindow()
        {
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            Native.SetForegroundWindow(Handle);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == showMessage && showMessage != 0) ShowWindow();
            base.WndProc(ref m);
            // Taskleisten-Knopf neu angelegt (z. B. nach dem Einblenden): Zahl erneut setzen.
            if (m.Msg == TaskbarButtonCreated && bridge != null) badge.ShowOnTaskbar(Handle, unread);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            SaveState();
            if (e.CloseReason == CloseReason.UserClosing && !quitting)
            {
                e.Cancel = true;
                Hide();
                SaveSession();
                if (!hintShown)
                {
                    hintShown = true; tipMail = 0;
                    tray.ShowBalloonTip(4000, "CloudDeck läuft weiter", "Zum Beenden: Rechtsklick auf das Wolkensymbol neben der Uhr.", ToolTipIcon.None);
                }
                return;
            }
            quitting = true;
            tray.Visible = false;
            SystemEvents.UserPreferenceChanged -= OnPreferenceChanged;
            base.OnFormClosing(e);
        }

        void SaveState()
        {
            Rectangle r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            try
            {
                File.WriteAllText(StateFile, string.Join(";", r.X, r.Y, r.Width, r.Height,
                    WindowState == FormWindowState.Maximized ? 1 : 0, current == null ? "" : current.Path));
            }
            catch (IOException ex) { Debug.WriteLine(ex); }
        }
    }

    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            // Ausserhalb von Dropbox: Sitzungsdaten duerfen nicht synchronisiert werden.
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CloudDeck");
            if (args.Length == 2 && args[0] == "--daten") dir = Path.GetFullPath(args[1]);
            Directory.CreateDirectory(dir);

            string id = "CloudDeck-" + dir.ToLowerInvariant().Replace('\\', '/');
            int message = Native.RegisterWindowMessage(id);
            bool first;
            using (Mutex mutex = new Mutex(true, id, out first))
            {
                if (!first)
                {
                    Native.AllowSetForegroundWindow(-1);
                    Native.PostMessage((IntPtr)0xFFFF, message, IntPtr.Zero, IntPtr.Zero);
                    return;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new MainForm(dir, message));
            }
        }
    }
}
