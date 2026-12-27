using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;

namespace CloudDeck
{
    // Bei der Anmeldung per Passcode bietet Apple kein "Angemeldet bleiben" an. Solche Cookies ohne Ablaufdatum vergisst der
    // Browser beim Beenden. Hier werden sie mit dem Windows-Konto verschluesselt gemerkt und beim naechsten Start wieder eingesetzt.
    class Session
    {
        static readonly string[] Sites = { "icloud.com", "apple.com", "icloud.com.cn", "apple.com.cn" };
        static readonly string[] Fields = { "name", "value", "path", "secure", "httpOnly", "sameSite", "priority", "sourceScheme", "sourcePort", "partitionKey" };
        readonly string file;
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        Task restored; // solange nicht fertig, wird nichts gespeichert: sonst ginge der gemerkte Stand verloren
        string saved;

        public Session(string dataDir) { file = Path.Combine(dataDir, "sitzung.bin"); }

        // Vor dem ersten Laden einer Seite abwarten; mehrere Ansichten teilen sich einen Durchgang.
        public Task Restore(CoreWebView2 core) { return restored ?? (restored = Load(core)); }

        // Der Browser wurde beendet: beim naechsten Oeffnen wieder einsetzen.
        public void Reset() { restored = null; }

        public void Forget() { restored = null; saved = null; File.Delete(file); }

        async Task Load(CoreWebView2 core)
        {
            try
            {
                if (!File.Exists(file)) return;
                string text = Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(file), null, DataProtectionScope.CurrentUser));
                HashSet<string> there = new HashSet<string>();
                foreach (Dictionary<string, object> c in await All(core)) there.Add(Key(c));
                foreach (Dictionary<string, object> c in json.Deserialize<List<Dictionary<string, object>>>(text))
                {
                    if (there.Contains(Key(c))) continue;
                    Dictionary<string, object> p = new Dictionary<string, object>();
                    foreach (string f in Fields) if (c.ContainsKey(f) && c[f] != null) p[f] = c[f];
                    string domain = (string)c["domain"];
                    // Ohne Punkt gilt das Cookie nur fuer genau diesen Server; das geht nur ueber die Adresse.
                    if (domain.StartsWith(".")) p["domain"] = domain;
                    else p["url"] = "https://" + domain + "/";
                    try { await core.CallDevToolsProtocolMethodAsync("Network.setCookie", json.Serialize(p)); }
                    catch (Exception ex) { Debug.WriteLine(ex.Message); } // eines abgelehnt: die uebrigen trotzdem
                }
            }
            catch (Exception ex) { Debug.WriteLine(ex.Message); } // unlesbar: dann eben neu anmelden
        }

        public async Task Save(CoreWebView2 core)
        {
            Task mine = restored;
            if (core == null || mine == null || !mine.IsCompleted) return;
            try
            {
                List<Dictionary<string, object>> keep = new List<Dictionary<string, object>>();
                foreach (Dictionary<string, object> c in await All(core))
                    if (true.Equals(c["session"]) && IsApple((string)c["domain"])) keep.Add(c);
                if (restored != mine) return; // inzwischen abgemeldet
                keep.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b) { return string.CompareOrdinal(Key(a), Key(b)); });
                string text = json.Serialize(keep);
                if (text == saved) return;
                File.WriteAllBytes(file + ".neu", ProtectedData.Protect(Encoding.UTF8.GetBytes(text), null, DataProtectionScope.CurrentUser));
                File.Delete(file);
                File.Move(file + ".neu", file);
                saved = text;
            }
            catch (Exception ex) { Debug.WriteLine(ex.Message); } // naechster Versuch folgt in einer Minute
        }

        async Task<List<Dictionary<string, object>>> All(CoreWebView2 core)
        {
            Dictionary<string, object> r = json.Deserialize<Dictionary<string, object>>(await core.CallDevToolsProtocolMethodAsync("Storage.getCookies", "{}"));
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            foreach (object c in (System.Collections.IEnumerable)r["cookies"]) list.Add((Dictionary<string, object>)c);
            return list;
        }

        string Key(Dictionary<string, object> c)
        {
            return c["domain"] + "|" + c["path"] + "|" + c["name"] + "|" + (c.ContainsKey("partitionKey") ? json.Serialize(c["partitionKey"]) : "");
        }

        static bool IsApple(string domain)
        {
            string d = domain.TrimStart('.');
            foreach (string s in Sites) if (d == s || d.EndsWith("." + s, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }
    }
}
