'use strict';
// ---------- Bruecke zur nativen App ----------
const Native = (() => {
  const waiting = new Map();
  let next = 1;
  const receive = m => {
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.ok) w.resolve(m.result);
    else w.reject(Object.assign(new Error(m.error), { login: m.login }));
  };
  const win = window.chrome && window.chrome.webview;
  if (win) win.addEventListener('message', e => receive(e.data));
  window.__reply = receive;
  return {
    call(op, args = {}) {
      return new Promise((resolve, reject) => {
        const id = next++;
        waiting.set(id, { resolve, reject });
        const message = { id, op, args };
        if (win) win.postMessage(message); else window.CloudDeck.post(JSON.stringify(message));
      });
    }
  };
})();

// ---------- Bytes und Text ----------
const binToBytes = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
const bytesToBin = b => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return s; };
const utf8Bin = s => bytesToBin(new TextEncoder().encode(s));
const b64utf8 = s => btoa(utf8Bin(s));
const decodeBin = (bin, charset) => {
  let d;
  try { d = new TextDecoder(charset || 'utf-8'); } catch { d = new TextDecoder('windows-1252'); }
  return d.decode(binToBytes(bin));
};
const safeAtob = s => { s = s.replace(/[^A-Za-z0-9+/]/g, ''); try { return atob(s.slice(0, s.length - (s.length % 4 === 1 ? 1 : 0))); } catch { return ''; } };
const unQP = s => s.replace(/[ \t]+(?=\r?\n|$)/g, '').replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

// ---------- MIME lesen ----------
const Mime = {
  words(raw) {
    let s = (raw || '').replace(/\r?\n[ \t]+/g, ' ');
    if (/[\x80-\xff]/.test(s)) s = decodeBin(s, 'utf-8');
    // Benachbarte kodierte Woerter gleicher Art erst zusammenfuegen (Zeichen koennen geteilt sein).
    s = s.replace(/(=\?[^?\s]+\?[bq]\?[^?]*\?=)\s+(?==\?[^?\s]+\?[bq]\?)/gi, '$1');
    return s.replace(/(?:=\?[^?\s]+\?[bq]\?[^?]*\?=)+/gi, run => {
      let out = '', bin = '', set = null;
      for (const m of run.matchAll(/=\?([^?\s]+)\?([bq])\?([^?]*)\?=/gi)) {
        const cs = m[1].split('*')[0].toLowerCase();
        if (set !== null && cs !== set) { out += decodeBin(bin, set); bin = ''; }
        set = cs;
        bin += m[2].toLowerCase() === 'b' ? safeAtob(m[3]) : unQP(m[3].replace(/_/g, ' ').replace(/ $/, '=20'));
      }
      return out + decodeBin(bin, set);
    });
  },
  headers(bin) {
    const h = {};
    for (const line of bin.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i > 0) { const k = line.slice(0, i).trim().toLowerCase(); if (!(k in h)) h[k] = line.slice(i + 1).trim(); }
    }
    return h;
  },
  params(value) {
    const out = { value: (value || '').split(';')[0].trim().toLowerCase() }, parts = {};
    for (const m of (value || '').matchAll(/;\s*([^=;\s]+)\s*=\s*("(?:[^"\\]|\\.)*"|[^;]*)/g)) {
      let v = m[2].trim();
      if (v[0] === '"') v = v.slice(1, -1).replace(/\\(.)/g, '$1');
      const k = m[1].toLowerCase().match(/^([^*]+)(?:\*(\d+))?(\*)?$/);
      if (!k) continue;
      if (k[2] === undefined && !k[3]) out[k[1]] = this.words(v);
      else (parts[k[1]] = parts[k[1]] || []).push({ n: +(k[2] || 0), enc: !!k[3], v });
    }
    for (const k in parts) {
      let set = 'utf-8', bin = '';
      for (const p of parts[k].sort((a, b) => a.n - b.n)) {
        let v = p.v;
        if (p.enc) {
          const m = p.n === 0 && v.match(/^([^']*)'[^']*'(.*)$/);
          if (m) { set = m[1] || set; v = m[2]; }
          v = v.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
        }
        bin += v;
      }
      out[k] = decodeBin(bin, set);
    }
    return out;
  },
  // Liefert { headers, html, text, files:[{name,type,cid,bin}] }; vertraegt abgeschnittene Nachrichten.
  parse(bin, depth = 0) {
    const cut = bin.search(/\r?\n\r?\n/);
    const head = bin.startsWith('\r\n') || bin.startsWith('\n') ? '' : cut < 0 ? bin : bin.slice(0, cut);
    const body = head === '' ? bin.replace(/^\r?\n/, '') : cut < 0 ? '' : bin.slice(cut).replace(/^\r?\n\r?\n/, '');
    const headers = this.headers(head);
    const type = this.params(headers['content-type'] || 'text/plain');
    const disp = this.params(headers['content-disposition']);
    const res = { headers, html: null, text: null, files: [] };
    if (type.value.startsWith('multipart/') && type.boundary && depth < 20) {
      const mark = '--' + type.boundary;
      const kids = ('\r\n' + body).split(new RegExp('\\r?\\n' + mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=--|[ \\t]*\\r?\\n)'))
        .slice(1).filter(p => !p.startsWith('--')).map(p => this.parse(p.replace(/^[ \t]*\r?\n/, ''), depth + 1));
      for (const k of kids) {
        res.files.push(...k.files);
        if (type.value === 'multipart/alternative') {
          if (k.html !== null) res.html = k.html;
          if (k.text !== null) res.text = k.text;
        } else {
          if (k.html !== null || res.html !== null)
            res.html = (res.html !== null ? res.html : res.text !== null ? textToHtml(res.text) : '') + (k.html !== null ? k.html : k.text !== null ? textToHtml(k.text) : '');
          if (k.text !== null) res.text = (res.text === null ? '' : res.text + '\n') + k.text;
        }
      }
      return res;
    }
    const enc = (headers['content-transfer-encoding'] || '').toLowerCase().trim();
    const data = enc === 'base64' ? safeAtob(body) : enc === 'quoted-printable' ? unQP(body) : body;
    const name = disp.filename || type.name;
    if (/^text\/(plain|html)$/.test(type.value) && disp.value !== 'attachment' && !(name && disp.value !== 'inline')) {
      const t = decodeBin(data, type.charset);
      if (type.value === 'text/html') res.html = t; else res.text = t;
    } else {
      res.files.push({ name: name || (type.value === 'message/rfc822' ? 'Nachricht.eml' : 'Anhang'), type: type.value,
        cid: (headers['content-id'] || '').replace(/[<>\s]/g, ''), bin: data });
    }
    return res;
  },
  addresses(raw) {
    const out = [];
    for (const part of (raw || '').match(/(?:"(?:[^"\\]|\\.)*"|<[^>]*>|[^,;"<])+/g) || []) {
      const m = part.match(/^\s*(.*?)\s*<([^>]*)>/s);
      const mail = (m ? m[2] : part).trim();
      if (!mail.includes('@')) continue;
      out.push({ name: m ? this.words(m[1].replace(/^"(.*)"$/s, '$1').replace(/\\(.)/g, '$1')) : '', mail: mail.replace(/^.*:\s*/, '') });
    }
    return out;
  },
  encodeWord(s) {
    if (/^[\x20-\x7e]*$/.test(s) && !s.includes('=?')) return s;
    const chunks = ['']; let size = 0;
    for (const c of s) {
      const n = new TextEncoder().encode(c).length;
      if (size + n > 42) { chunks.push(''); size = 0; }
      chunks[chunks.length - 1] += c; size += n;
    }
    return chunks.map(c => `=?UTF-8?B?${b64utf8(c)}?=`).join('\r\n ');
  },
  formatAddress: a => !a.name ? a.mail : (/^[\x20-\x7e]*$/.test(a.name) ? `"${a.name.replace(/["\\]/g, '\\$&')}"` : Mime.encodeWord(a.name)) + ` <${a.mail}>`,
  build({ from, to, cc, bcc = [], subject, text, html = null, files, inReplyTo, references, id = crypto.randomUUID() }) {
    const wrap = b => (b.match(/.{1,76}/g) || ['']).join('\r\n');
    const d = new Date(), p = n => String(n).padStart(2, '0'), off = -d.getTimezoneOffset();
    const date = `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]}, ${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${off < 0 ? '-' : '+'}${p(Math.floor(Math.abs(off) / 60))}${p(Math.abs(off) % 60)}`;
    const list = a => a.map(Mime.formatAddress).join(',\r\n ');
    const clean = s => s.replace(/[\r\n]+/g, ' ');
    const h = [`Date: ${date}`, `Message-ID: <${id}@${from.mail.split('@')[1]}>`, `From: ${Mime.formatAddress(from)}`];
    if (to.length) h.push(`To: ${list(to)}`);
    if (cc.length) h.push(`Cc: ${list(cc)}`);
    if (bcc.length) h.push(`Bcc: ${list(bcc)}`); // nur in Entwuerfen
    h.push(`Subject: ${Mime.encodeWord(clean(subject))}`);
    if (inReplyTo) h.push(`In-Reply-To: ${clean(inReplyTo)}`, `References: ${clean(references || inReplyTo).split(/\s+/).slice(-20).join('\r\n ')}`);
    h.push('MIME-Version: 1.0');
    const multi = (type, list) => { const mark = 'cd-' + crypto.randomUUID(); return `Content-Type: multipart/${type}; boundary="${mark}"\r\n\r\n` + list.map(x => `--${mark}\r\n${x}`).join('') + `--${mark}--\r\n`; };
    const textual = (type, s) => `Content-Type: text/${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64utf8(s.replace(/\r?\n/g, '\r\n')))}\r\n`;
    let textPart = textual('plain', text);
    if (html !== null) {
      // Eingebettete Bilder als eigene Teile: viele Mailprogramme zeigen data:-Adressen nicht an.
      const inline = [], body = html.replace(/src="data:(image\/[\w.+-]+);base64,([^"]+)"/g, (_, type, data) => { const cid = crypto.randomUUID() + '@clouddeck'; inline.push(`Content-Type: ${type}\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <${cid}>\r\nContent-Disposition: inline\r\n\r\n${wrap(data)}\r\n`); return `src="cid:${cid}"`; });
      const page = textual('html', `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${body}</body></html>`);
      textPart = multi('alternative', [textPart, inline.length ? multi('related', [page, ...inline]) : page]);
    }
    if (!files.length) return h.join('\r\n') + '\r\n' + textPart;
    const parts = files.map(f => `Content-Type: ${/^[\w.+-]+\/[\w.+-]+$/.test(f.type) ? f.type : 'application/octet-stream'}\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment;\r\n filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())}\r\n\r\n${wrap(btoa(f.bin))}\r\n`);
    return h.join('\r\n') + '\r\n' + multi('mixed', [textPart, ...parts]);
  }
};
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function textToHtml(t) {
  return '<div style="white-space:pre-wrap;overflow-wrap:anywhere">' + escapeHtml(t).replace(/https?:\/\/[^\s<>]+[^\s<>.,;:!?)]/g, u => `<a href="${u}">${u}</a>`) + '</div>';
}

// ---------- IMAP ----------
const Imap = {
  // Zerlegt eine Antwort in Listen aus Werten; Literale {n} bleiben als Rohbytes erhalten.
  lines(bin) {
    const out = [];
    let i = 0;
    while (i < bin.length) {
      let start = i, end;
      for (;;) {
        end = bin.indexOf('\r\n', i);
        if (end < 0) { end = bin.length; break; }
        const m = bin.slice(Math.max(start, end - 12), end).match(/\{(\d+)\}$/);
        if (!m) break;
        i = end + 2 + +m[1];
      }
      out.push(bin.slice(start, end));
      i = end + 2;
    }
    return out;
  },
  tokens(s) {
    let i = 0;
    const list = () => {
      const out = [];
      while (i < s.length) {
        const c = s[i];
        if (c === ' ') i++;
        else if (c === '(') { i++; out.push(list()); }
        else if (c === ')') { i++; return out; }
        else if (c === '"') {
          let v = ''; i++;
          while (i < s.length && s[i] !== '"') { if (s[i] === '\\') i++; v += s[i++]; }
          i++; out.push(v);
        } else {
          const lit = c === '{' && s.slice(i, i + 14).match(/^\{(\d+)\}\r\n/);
          if (lit) { i += lit[0].length; out.push(s.slice(i, i + +lit[1])); i += +lit[1]; continue; }
          let v = '';
          while (i < s.length && !' ()'.includes(s[i])) {
            if (s[i] === '[') { const e = s.indexOf(']', i); if (e > 0) { v += s.slice(i, e + 1); i = e + 1; continue; } }
            v += s[i++];
          }
          out.push(v);
        }
      }
      return out;
    };
    return list();
  },
  async run(folder, cmd, literal) {
    const bin = atob(await Native.call('imap', { folder, cmd, literal: literal === undefined ? null : btoa(literal) }));
    const lines = this.lines(bin), last = lines.filter(l => /^a\d+ /.test(l)).pop() || '';
    if (!/^a\d+ OK/i.test(last)) throw new Error('Mailserver: ' + last.replace(/^a\d+ /, ''));
    return lines;
  },
  async folders() {
    const known = { inbox: 'inbox', 'sent messages': 'sent', drafts: 'drafts', archive: 'archive', junk: 'junk', 'deleted messages': 'trash' };
    return (await this.run('', 'LIST "" "*"')).filter(l => /^\* LIST /i.test(l)).map(l => {
      const t = this.tokens(l.slice(7)), flags = t[0].map(f => f.toLowerCase());
      const role = known[t[2].toLowerCase()] || ['sent', 'drafts', 'archive', 'junk', 'trash'].find(r => flags.includes('\\' + r));
      return { raw: t[2], sep: t[1] === 'NIL' ? '' : t[1], role, noselect: flags.includes('\\noselect'), name: this.utf7(t[2]).split(t[1] === 'NIL' ? '\0' : t[1]).join(' › ') };
    }).filter(f => !f.noselect);
  },
  utf7: s => s.replace(/&([^-]*)-/g, (_, b) => {
    if (!b) return '&';
    const bin = safeAtob(b.replace(/,/g, '/')); let r = '';
    for (let i = 0; i + 1 < bin.length; i += 2) r += String.fromCharCode(bin.charCodeAt(i) << 8 | bin.charCodeAt(i + 1));
    return r;
  }),
  utf7enc: s => s.replace(/[^\x20-\x7e]+|&/g, m => m === '&' ? '&-' : '&' + btoa([...Array(m.length).keys()].map(i => String.fromCharCode(m.charCodeAt(i) >> 8, m.charCodeAt(i) & 255)).join('')).replace(/=+$/, '').replace(/\//g, ',') + '-'),
  quote: s => '"' + s.replace(/["\\]/g, '\\$&') + '"',
  // Sammelansicht "Markiert" ueber mehrere Ordner: die Nummer enthaelt den Ordner (Platz * 1e10 + UID).
  ALL: '\0markiert', sources: [], boxes: [''],
  place(raw) { let i = this.boxes.indexOf(raw); if (i < 0) i = this.boxes.push(raw) - 1; return i * 1e10; },
  split(folder, uids) {
    if (folder !== this.ALL) return [[folder, uids, 0]];
    const by = new Map();
    for (const u of uids) { const i = Math.floor(u / 1e10); if (!by.has(i)) by.set(i, []); by.get(i).push(u % 1e10); }
    return [...by].map(([i, list]) => [this.boxes[i], list, i * 1e10]);
  },
  day: o => new Date(String(o.INTERNALDATE).trim().replace(/^(\d+)-(\w+)-/, '$1 $2 ')),
  async flagged(text, filter) {
    const all = [];
    for (const raw of this.sources) {
      const uids = await this.search(raw, text, 'FLAGGED' + (filter && ' ' + filter));
      for (const o of await this.fetch(raw, uids, 'INTERNALDATE')) all.push([this.place(raw) + +o.UID, +this.day(o) || 0]);
    }
    return all.sort((a, b) => b[1] - a[1]).map(x => x[0]);
  },
  async countFlagged() { let n = 0; for (const raw of this.sources) n += (await this.search(raw, '', 'FLAGGED')).length; return n; },
  any: list => list.length > 1 ? `OR ${list[0]} ${Imap.any(list.slice(1))}` : list[0],
  // filter: IMAP-Suchausdruck oder ''
  async search(folder, text, filter = '') {
    if (folder === this.ALL) return this.flagged(text, filter);
    const cmd = 'UNDELETED' + (filter && ' ' + filter);
    const lines = text ? await this.run(folder, `UID SEARCH CHARSET UTF-8 ${cmd} TEXT`, utf8Bin(text)) : await this.run(folder, 'UID SEARCH ' + cmd);
    return lines.filter(l => /^\* SEARCH/i.test(l)).flatMap(l => l.slice(8).trim().split(/\s+/)).filter(Boolean).map(Number).sort((a, b) => b - a);
  },
  async fetch(folder, uids, what) {
    const out = [];
    for (const [raw, list, base] of this.split(folder, uids)) await this.parts(list, async u => { for (const o of await this.fetchPart(raw, u, what)) out.push({ ...o, UID: +o.UID + base }); });
    return out;
  },
  async fetchPart(folder, uids, what) {
    return (await this.run(folder, `UID FETCH ${uids.join(',')} (UID FLAGS ${what})`)).filter(l => /^\* \d+ FETCH /i.test(l)).map(l => {
      const t = this.tokens(l.replace(/^\* \d+ FETCH /i, ''))[0], o = {};
      for (let i = 0; i + 1 < t.length; i += 2) o[String(t[i]).toUpperCase()] = t[i + 1];
      return o;
    }).filter(o => o.UID);
  },
  async list(folder, uids) {
    const rows = await this.fetch(folder, uids, 'INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] BODY.PEEK[TEXT]<0.3000>');
    return rows.map(o => {
      const head = o[Object.keys(o).find(k => k.startsWith('BODY[HEADER'))] || '', text = o[Object.keys(o).find(k => k.startsWith('BODY[TEXT'))] || '';
      const m = Mime.parse(head.replace(/(\r?\n)*$/, '') + '\r\n\r\n' + text), date = new Date(m.headers.date || '');
      const plain = m.text || (m.html ? new DOMParser().parseFromString(m.html.replace(/<style[\s\S]*?(<\/style>|$)/gi, ''), 'text/html').body.textContent : '');
      const flags = o.FLAGS.map(f => f.toLowerCase());
      return { uid: +o.UID, seen: flags.includes('\\seen'), flagged: flags.includes('\\flagged'), answered: flags.includes('\\answered'),
        from: Mime.addresses(m.headers.from), to: Mime.addresses(m.headers.to), subject: Mime.words(m.headers.subject),
        date: isNaN(date) ? this.day(o) : date,
        attach: /multipart\/mixed/i.test(m.headers['content-type'] || ''), preview: plain.replace(/[\s\u00ad\u034f\u200b-\u200f\ufeff]+/g, ' ').trim().slice(0, 160) };
    }).sort((a, b) => uids.indexOf(a.uid) - uids.indexOf(b.uid));
  },
  // Kopfzeilen, an denen sich Rundschreiben und automatische Mails erkennen lassen.
  async kinds(folder, uids) {
    return (await this.fetch(folder, uids, 'BODY.PEEK[HEADER.FIELDS (FROM SUBJECT LIST-UNSUBSCRIBE LIST-ID PRECEDENCE)]')).map(o => ({ uid: +o.UID, headers: Mime.headers(o[Object.keys(o).find(k => k.startsWith('BODY[HEADER'))] || '') }));
  },
  // Die zuletzt geoeffneten Mails bleiben im Arbeitsspeicher: Vorschau, dann Oeffnen laedt nur einmal.
  recent: new Map(),
  async message(folder, uid) {
    const key = folder + '\n' + uid; let msg = this.recent.get(key);
    if (msg) this.recent.delete(key); else msg = await this.fetchMessage(folder, uid);
    if (msg.files.reduce((n, f) => n + f.bin.length, 0) < 3e6) this.recent.set(key, msg);
    if (this.recent.size > 20) this.recent.delete(this.recent.keys().next().value);
    return msg;
  },
  async fetchMessage(folder, uid) {
    const o = (await this.fetch(folder, [uid], 'BODY.PEEK[]'))[0];
    if (!o) throw new Error('Die Nachricht ist nicht mehr vorhanden.');
    return Mime.parse(o['BODY[]'] || '');
  },
  async unseen(folder) {
    const m = (await this.run('', `STATUS ${this.quote(folder)} (UNSEEN)`)).join(' ').match(/UNSEEN (\d+)/i);
    return m ? +m[1] : 0;
  },
  create: name => Imap.run('', 'CREATE ' + Imap.quote(name)),
  rename: (from, to) => Imap.run('', `RENAME ${Imap.quote(from)} ${Imap.quote(to)}`),
  // Lange Listen aufteilen: Server begrenzen die Laenge einer Befehlszeile.
  async parts(uids, fn) { for (let i = 0; i < uids.length; i += 200) await fn(uids.slice(i, i + 200)); },
  async flag(folder, uids, flag, on) { for (const [raw, list] of this.split(folder, uids)) await this.parts(list, u => this.run(raw, `UID STORE ${u.join(',')} ${on ? '+' : '-'}FLAGS.SILENT (${flag})`)); },
  async move(folder, uids, target) { for (const [raw, list] of this.split(folder, uids)) if (raw !== target) await this.parts(list, u => this.movePart(raw, u, target)); },
  async movePart(folder, uids, target) {
    const quoted = this.quote(target);
    try { await this.run(folder, `UID MOVE ${uids.join(',')} ${quoted}`); } catch (e) {
      if (!e.message.startsWith('Mailserver:')) throw e;
      await this.run(folder, `UID COPY ${uids.join(',')} ${quoted}`);
      await this.erase(folder, uids);
    }
  },
  async erase(folder, uids) {
    await this.flag(folder, uids, '\\Deleted', true);
    // Nur genau diese Nachrichten entfernen; ohne UIDPLUS bleiben sie markiert und werden ausgeblendet.
    try { await this.parts(uids, u => this.run(folder, `UID EXPUNGE ${u.join(',')}`)); } catch (e) { console.warn(e.message); }
  },
  // Liefert die Nummer der abgelegten Nachricht, falls der Server sie nennt, sonst 0.
  async append(folder, flags, bin) { const m = (await this.run('', `APPEND ${this.quote(folder)} (${flags})`, bin)).join('\n').match(/\[APPENDUID \d+ (\d+)\]/i); return m ? +m[1] : 0; },
  async byId(folder, id) { return (await this.run(folder, `UID SEARCH HEADER Message-ID ${this.quote(id)}`)).filter(l => /^\* SEARCH/i.test(l)).flatMap(l => l.slice(8).trim().split(/\s+/)).filter(Boolean).map(Number).pop() || 0; }
};

// ---------- CalDAV / CardDAV ----------
const Dav = {
  homes: {},
  async request(method, url, { headers = {}, body = '', ok = [200, 201, 204, 207] } = {}) {
    for (let hop = 0; hop < 6; hop++) {
      const r = await Native.call('http', { method, url, headers, body: b64utf8(body) });
      if ([301, 302, 307, 308].includes(r.status) && r.location) { url = new URL(r.location, url).href; continue; }
      if (r.status === 401) throw Object.assign(new Error('Apple hat die Anmeldung abgelehnt. Prüfe Apple Account und App-Passwort.'), { login: true, status: 401 });
      if (r.status === 412) throw new Error('Der Eintrag wurde inzwischen auf einem anderen Gerät geändert. Bitte neu laden.');
      if (!ok.includes(r.status)) throw Object.assign(new Error(`iCloud antwortet mit Fehler ${r.status}.`), { status: r.status });
      return { url, etag: r.etag, text: decodeBin(atob(r.body), 'utf-8') };
    }
    throw new Error('Zu viele Weiterleitungen.');
  },
  async multi(method, url, depth, body) {
    const r = await this.request(method, url, { headers: { Depth: String(depth), 'Content-Type': 'application/xml; charset=utf-8' }, body: '<?xml version="1.0" encoding="utf-8"?>' + body });
    const doc = new DOMParser().parseFromString(r.text, 'application/xml');
    return [...doc.getElementsByTagNameNS('*', 'response')].map(el => {
      const stats = [...el.getElementsByTagNameNS('*', 'propstat')].filter(p => { const s = p.getElementsByTagNameNS('*', 'status')[0]; return !s || / 2\d\d/.test(s.textContent); });
      const find = n => { for (const s of stats) { const e = s.getElementsByTagNameNS('*', n)[0]; if (e) return e; } return null; };
      const href = [...el.children].find(c => c.localName === 'href');
      return { url: new URL(href.textContent.trim(), r.url).href, find, text: n => { const e = find(n); return e ? e.textContent.trim() : ''; } };
    });
  },
  // Die gemerkte Adresse spart bei jedem Start zwei Anfragen. Gilt sie nicht mehr, wird sie neu erfragt.
  async at(kind, fn) {
    const known = await Cache.get('adresse-' + kind);
    if (known && !this.homes[kind]) try { const r = await fn(known); this.homes[kind] = this.homes[kind] || Promise.resolve(known); return r; } catch (e) { if (!e.status) throw e; }
    const home = await this.home(kind); if (home !== known) Cache.set('adresse-' + kind, home);
    return fn(home);
  },
  home(kind) {
    if (!this.homes[kind]) {
      this.homes[kind] = (async () => {
        const [base, prop, ns] = kind === 'cal' ? ['https://caldav.icloud.com/', 'calendar-home-set', 'urn:ietf:params:xml:ns:caldav'] : ['https://contacts.icloud.com/', 'addressbook-home-set', 'urn:ietf:params:xml:ns:carddav'];
        const link = async (url, name, xml) => {
          for (const r of await this.multi('PROPFIND', url, 0, xml)) { const e = r.find(name), h = e && e.getElementsByTagNameNS('*', 'href')[0]; if (h) return new URL(h.textContent.trim(), r.url).href; }
          throw new Error('iCloud hat keine Adresse für diesen Dienst geliefert.');
        };
        const me = await link(base, 'current-user-principal', '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>');
        return link(me, prop, `<d:propfind xmlns:d="DAV:" xmlns:c="${ns}"><d:prop><c:${prop}/></d:prop></d:propfind>`);
      })();
      this.homes[kind].catch(() => { delete this.homes[kind]; });
    }
    return this.homes[kind];
  },
  async calendars() {
    const rows = await this.at('cal', home => this.multi('PROPFIND', home, 1, '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:prop><d:displayname/><d:resourcetype/><a:calendar-color/><c:supported-calendar-component-set/><d:current-user-privilege-set/></d:prop></d:propfind>'));
    return rows.filter(r => {
      const t = r.find('resourcetype'), comp = r.find('supported-calendar-component-set');
      return t && t.getElementsByTagNameNS('urn:ietf:params:xml:ns:caldav', 'calendar').length && (!comp || [...comp.children].some(c => c.getAttribute('name') === 'VEVENT'));
    }).map(r => {
      const p = r.find('current-user-privilege-set'), color = r.text('calendar-color').slice(0, 7);
      return { url: r.url, name: r.text('displayname') || 'Kalender', color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#0a84ff',
        writable: !p || ['all', 'write', 'write-content', 'bind'].some(n => p.getElementsByTagNameNS('DAV:', n).length) };
    });
  },
  // Ohne Zeitraum: alle Termine des Kalenders (fuer die Suche).
  async events(cal, from, to) {
    const z = d => d.toISOString().replace(/[-:]|\.\d+/g, '');
    const rows = await this.multi('REPORT', cal.url, 1, `<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR">${from ? `<c:comp-filter name="VEVENT"><c:time-range start="${z(from)}" end="${z(to)}"/></c:comp-filter>` : '<c:comp-filter name="VEVENT"/>'}</c:comp-filter></c:filter></c:calendar-query>`);
    return rows.map(r => ({ url: r.url, etag: r.text('getetag'), data: r.text('calendar-data') })).filter(r => r.data);
  },
  // old: letzter Stand. Nur Neues und Geaendertes wird geladen; ohne Aenderung kommt old selbst zurueck.
  async contacts(old, full) {
    const books = (await this.at('card', home => this.multi('PROPFIND', home, 1, '<d:propfind xmlns:d="DAV:" xmlns:s="http://calendarserver.org/ns/"><d:prop><d:resourcetype/><s:getctag/></d:prop></d:propfind>')))
      .filter(r => { const t = r.find('resourcetype'); return t && t.getElementsByTagNameNS('urn:ietf:params:xml:ns:carddav', 'addressbook').length; }).map(r => ({ url: r.url, tag: r.text('getctag') }));
    const state = books.every(b => b.tag) ? JSON.stringify(books) : '';
    if (old && !full && state && state === old.state) return old;
    const plain = t => t.replace(/^W\/|"/g, ''), have = new Map(old ? old.cards.map(c => [c.url, c]) : []), out = [];
    for (const b of books) {
      const refs = (await this.multi('PROPFIND', b.url, 1, '<d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>')).map(r => ({ url: r.url, etag: r.text('getetag') })).filter(r => /\.vcf$/i.test(new URL(r.url).pathname));
      const parts = [], miss = refs.filter(r => { const c = have.get(r.url); if (!c || !r.etag || plain(c.etag) !== plain(r.etag)) return true; out.push(c); return false; }).map(r => r.url);
      for (let i = 0; i < miss.length; i += 50) parts.push(miss.slice(i, i + 50));
      const next = async () => {
        for (let part; (part = parts.shift());) {
          const rows = await this.multi('REPORT', b.url, 1, `<c:addressbook-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav"><d:prop><d:getetag/><c:address-data/></d:prop>${part.map(u => `<d:href>${escapeHtml(new URL(u).pathname)}</d:href>`).join('')}</c:addressbook-multiget>`);
          out.push(...rows.map(r => ({ url: r.url, etag: r.text('getetag'), data: r.text('address-data') })).filter(r => r.data));
        }
      };
      await Promise.all([next(), next(), next()]);
    }
    return { state, book: books[0] && books[0].url, cards: out };
  },
  put: (url, type, body, etag) => Dav.request('PUT', url, { headers: { 'Content-Type': type + '; charset=utf-8', ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }) }, body }),
  remove: (url, etag) => Dav.request('DELETE', url, { headers: etag ? { 'If-Match': etag } : {} })
};

// ---------- Gemeinsames Zeilenformat von iCalendar und vCard ----------
const Lines = {
  unfold: t => t.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter(Boolean),
  fold(lines) {
    const out = [];
    for (const l of lines) {
      let cur = '', size = 0;
      for (const c of l) {
        const n = c < '\x80' ? 1 : c < '\u0800' ? 2 : c.length === 2 ? 4 : 3;
        if (size + n > 74) { out.push(cur); cur = ' '; size = 1; }
        cur += c; size += n;
      }
      out.push(cur);
    }
    return out.join('\r\n') + '\r\n';
  },
  parse(line) {
    let q = false, i = 0;
    for (; i < line.length; i++) { if (line[i] === '"') q = !q; else if (line[i] === ':' && !q) break; }
    const [full, ...ps] = line.slice(0, i).match(/(?:"[^"]*"|[^;"])+/g) || [''];
    const dot = full.lastIndexOf('.'), params = {};
    for (const p of ps) { const e = p.indexOf('='), k = (e < 0 ? 'TYPE' : p.slice(0, e)).toUpperCase(), v = (e < 0 ? p : p.slice(e + 1)).replace(/"/g, ''); params[k] = params[k] ? params[k] + ',' + v : v; }
    return { group: dot < 0 ? '' : full.slice(0, dot), name: full.slice(dot + 1).toUpperCase(), params, value: line.slice(i + 1) };
  },
  esc: s => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1'),
  unesc: s => s.replace(/\\(.)/g, (_, c) => c === 'n' || c === 'N' ? '\n' : c),
  split: s => (s.match(/(?:\\.|[^;\\])*(?:;|$)/g) || []).slice(0, -1).concat(s.endsWith(';') || !s ? [''] : []).map(x => Lines.unesc(x.replace(/;$/, '')))
};

// ---------- iCalendar ----------
const Ical = {
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  formats: {},
  offset(tz, ms) {
    const f = this.formats[tz] = this.formats[tz] || new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    const p = {}; for (const x of f.formatToParts(ms)) p[x.type] = +x.value;
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
  },
  // "Wandzeit" (als Pseudo-UTC) <-> echter Zeitpunkt
  toReal(wall, tz) { let t = wall - this.offset(tz, wall); return wall - this.offset(tz, t); },
  toWall(real, tz) { return real + this.offset(tz, real); },
  date(p) {
    const m = p.value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?/);
    if (!m) return null;
    const wall = Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    if (!m[4]) return { wall, day: true, tz: this.zone };
    let tz = m[7] ? 'UTC' : p.params.TZID || this.zone;
    try { this.offset(tz, 0); } catch { tz = this.zone; }
    return { wall, day: false, tz };
  },
  real: d => new Date(Ical.toReal(d.wall, d.tz)),
  events(text) {
    const out = []; let cur = null, depth = 0;
    for (const line of Lines.unfold(text)) {
      const p = Lines.parse(line);
      if (p.name === 'BEGIN' && p.value.toUpperCase() === 'VEVENT') { cur = { exdates: [], people: 0 }; depth = 0; continue; }
      if (!cur) continue;
      if (p.name === 'BEGIN') { depth++; continue; }
      if (p.name === 'END') { if (depth) { depth--; continue; } if (cur.start) out.push(cur); cur = null; continue; }
      if (depth) continue;
      if (p.name === 'DTSTART') cur.start = this.date(p);
      else if (p.name === 'DTEND') cur.end = this.date(p);
      else if (p.name === 'DURATION') { const m = p.value.match(/P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/); if (m) cur.length = ((+m[1] || 0) * 604800 + (+m[2] || 0) * 86400 + (+m[3] || 0) * 3600 + (+m[4] || 0) * 60 + (+m[5] || 0)) * 1000; }
      else if (p.name === 'RRULE') cur.rrule = Object.fromEntries(p.value.toUpperCase().split(';').map(x => x.split('=')));
      else if (p.name === 'EXDATE') cur.exdates.push(...p.value.split(',').map(v => this.date({ value: v, params: p.params })).filter(Boolean));
      else if (p.name === 'RECURRENCE-ID') cur.rid = this.date(p);
      else if (p.name === 'ATTENDEE') cur.people++;
      else if (p.name === 'URL') cur.url = p.value.trim();
      else if (['SUMMARY', 'LOCATION', 'DESCRIPTION', 'UID', 'STATUS'].includes(p.name)) cur[p.name.toLowerCase()] = Lines.unesc(p.value);
    }
    return out;
  },
  // Alle Startzeiten (Wandzeit) einer Serie bis zur Grenze.
  expand(ev, limitReal) {
    const r = ev.rrule, s = ev.start.wall, D = 86400000, S = new Date(s), time = s - Date.UTC(S.getUTCFullYear(), S.getUTCMonth(), S.getUTCDate());
    const nums = k => r[k] ? r[k].split(',').map(Number) : null, names = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    const days = r.BYDAY ? r.BYDAY.split(',').map(d => ({ n: parseInt(d, 10) || 0, d: names.indexOf(d.slice(-2)) })) : null;
    const step = Math.max(1, +r.INTERVAL || 1), months = nums('BYMONTH'), mdays = nums('BYMONTHDAY'), pos = nums('BYSETPOS');
    const until = r.UNTIL ? this.date({ value: r.UNTIL, params: {} }) : null;
    const max = Math.min(limitReal, until ? (until.day ? this.toReal(until.wall + D - 1000, ev.start.tz) : this.real(until).getTime()) : Infinity);
    const inMonth = (y, m) => {
      const first = Date.UTC(y, m, 1), Y = new Date(first).getUTCFullYear(), M = new Date(first).getUTCMonth(), len = new Date(Date.UTC(Y, M + 1, 0)).getUTCDate(), out = [];
      for (let d = 1; d <= len; d++) {
        const wd = new Date(Date.UTC(Y, M, d)).getUTCDay();
        const a = !mdays || mdays.some(x => x === d || x === d - len - 1);
        const b = !days || days.some(x => x.d === wd && (!x.n || x.n === Math.ceil(d / 7) || x.n === -Math.ceil((len - d + 1) / 7)));
        if (a && b && (mdays || days || d === S.getUTCDate())) out.push(Date.UTC(Y, M, d) + time);
      }
      return out;
    };
    const out = []; let count = +r.COUNT || Infinity;
    const wkst = Math.max(0, names.indexOf(r.WKST || 'MO')), week = s - ((S.getUTCDay() - wkst + 7) % 7) * D;
    for (let i = 0; i < 40000; i += 1) {
      let c = [], floor;
      if (r.FREQ === 'DAILY') {
        floor = s + i * step * D; const d = new Date(floor);
        if ((!months || months.includes(d.getUTCMonth() + 1)) && (!days || days.some(x => x.d === d.getUTCDay())) && (!mdays || mdays.includes(d.getUTCDate()))) c = [floor];
      } else if (r.FREQ === 'WEEKLY') {
        floor = week + i * step * 7 * D;
        for (let k = 0; k < 7; k++) { const t = floor + k * D, d = new Date(t); if ((days ? days.some(x => x.d === d.getUTCDay()) : d.getUTCDay() === S.getUTCDay()) && (!months || months.includes(d.getUTCMonth() + 1))) c.push(t); }
      } else if (r.FREQ === 'MONTHLY') {
        floor = Date.UTC(S.getUTCFullYear(), S.getUTCMonth() + i * step, 1);
        if (!months || months.includes(new Date(floor).getUTCMonth() + 1)) c = inMonth(S.getUTCFullYear(), S.getUTCMonth() + i * step);
      } else if (r.FREQ === 'YEARLY') {
        const y = S.getUTCFullYear() + i * step; floor = Date.UTC(y, 0, 1);
        for (const m of months ? [...months].sort((a, b) => a - b) : [S.getUTCMonth() + 1]) c.push(...inMonth(y, m - 1));
      } else return [s];
      if (pos) c = c.filter((_, k) => pos.includes(k + 1) || pos.includes(k - c.length));
      for (const t of c) {
        if (t < s) continue;
        if (this.toReal(t, ev.start.tz) > max) return out;
        out.push(t);
        if (--count <= 0) return out;
      }
      if (this.toReal(floor, ev.start.tz) > max) return out;
    }
    return out;
  },
  // Konkrete Termine einer Kalenderdatei im Zeitraum.
  instances(item, from, to) {
    const all = this.events(item.data), moved = all.filter(e => e.rid), out = [];
    const add = (e, wall, series) => {
      if (e.status === 'CANCELLED') return;
      const start = new Date(this.toReal(wall, e.start.tz));
      const span = e.end ? e.end.day ? e.end.wall - e.start.wall : this.real(e.end) - this.real(e.start) : e.length !== undefined ? e.length : e.start.day ? 86400000 : 0;
      const end = e.start.day ? new Date(this.toReal(wall + (span || 86400000), e.start.tz)) : new Date(+start + span);
      if (start < to && (end > from || +start >= +from)) out.push({ item, title: e.summary || 'Ohne Titel', location: e.location || '', notes: e.description || '', url: e.url || '', people: e.people, day: e.start.day, start, end, wall, tz: e.start.tz, rid: e.rid, series });
    };
    for (const e of all) {
      if (e.rid) add(e, e.start.wall, true);
      else if (!e.rrule) add(e, e.start.wall, false);
      else {
        const skip = new Set([...e.exdates, ...moved.map(m => m.rid)].map(d => +this.real(d)));
        for (const w of this.expand(e, +to)) if (!skip.has(this.toReal(w, e.start.tz))) add(e, w, true);
      }
    }
    return out;
  },
  stamp: (wall, day) => { const s = new Date(wall).toISOString().replace(/[-:]|\.\d+/g, ''); return day ? s.slice(0, 8) : s.slice(0, 15); },
  line: (name, wall, day, tz) => day ? `${name};VALUE=DATE:${Ical.stamp(wall, true)}` : tz === 'UTC' ? `${name}:${Ical.stamp(wall)}Z` : `${name};TZID=${tz}:${Ical.stamp(wall)}`,
  now: () => new Date().toISOString().replace(/[-:]|\.\d+/g, ''),
  // Zeitzonenregeln aus den Umstellungen des Jahres ableiten.
  timezone(tz, year) {
    const fmt = o => { const m = Math.abs(o) / 60000; return (o < 0 ? '-' : '+') + String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0'); };
    const out = ['BEGIN:VTIMEZONE', 'TZID:' + tz]; let found = 0, prev = this.offset(tz, Date.UTC(year, 0, 1));
    for (let h = 1; h <= 8784; h++) {
      const t = Date.UTC(year, 0, 1, h), o = this.offset(tz, t);
      if (o === prev) continue;
      const w = new Date(t + prev), d = w.getUTCDate(), last = d + 7 > new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth() + 1, 0)).getUTCDate(), kind = o > prev ? 'DAYLIGHT' : 'STANDARD';
      out.push('BEGIN:' + kind, `DTSTART:1970${this.stamp(+w).slice(4)}`.replace(/1970(\d\d)\d\d/, (_, m) => {
        const wd = w.getUTCDay(); let x = last ? new Date(Date.UTC(1970, +m, 0)) : new Date(Date.UTC(1970, m - 1, 1 + 7 * (Math.ceil(d / 7) - 1)));
        while (x.getUTCDay() !== wd) x = new Date(+x + (last ? -86400000 : 86400000));
        return this.stamp(+x, true);
      }), `RRULE:FREQ=YEARLY;BYMONTH=${w.getUTCMonth() + 1};BYDAY=${last ? -1 : Math.ceil(d / 7)}${['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][w.getUTCDay()]}`, 'TZOFFSETFROM:' + fmt(prev), 'TZOFFSETTO:' + fmt(o), 'END:' + kind);
      prev = o; found++;
    }
    if (!found) out.push('BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:' + fmt(prev), 'TZOFFSETTO:' + fmt(prev), 'END:STANDARD');
    return [...out, 'END:VTIMEZONE'];
  },
  create(f) {
    const uid = crypto.randomUUID().toUpperCase(), tz = this.zone, now = this.now();
    const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CloudDeck//DE', 'CALSCALE:GREGORIAN', ...(f.day ? [] : this.timezone(tz, new Date(f.start).getUTCFullYear())),
      'BEGIN:VEVENT', 'UID:' + uid, 'DTSTAMP:' + now, 'CREATED:' + now, this.line('DTSTART', f.start, f.day, tz), this.line('DTEND', f.end, f.day, tz), 'SUMMARY:' + Lines.esc(f.title)];
    if (f.location) l.push('LOCATION:' + Lines.esc(f.location));
    if (f.notes) l.push('DESCRIPTION:' + Lines.esc(f.notes));
    if (f.repeat) l.push('RRULE:FREQ=' + f.repeat);
    if (f.url) l.push('URL;VALUE=URI:' + f.url);
    for (const m of new Set(f.alarms)) l.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Erinnerung', `TRIGGER:-PT${m}M`, 'END:VALARM');
    return { uid, text: Lines.fold([...l, 'END:VEVENT', 'END:VCALENDAR']) };
  },
  // Eigenstaendige Kopie eines einzelnen Termins mit neuer Kennung: ohne Serie und ohne Teilnehmer, damit niemand Post bekommt.
  copy(text, set, rid) {
    const head = []; let block = null, depth = 0, pick = null;
    for (const line of Lines.unfold(text)) {
      const p = Lines.parse(line);
      if (!block) { if (p.name === 'BEGIN' && p.value === 'VEVENT') { block = []; depth = 0; } else head.push(line); continue; }
      if (p.name === 'END' && !depth) {
        const r = block.map(Lines.parse).find(x => x.name === 'RECURRENCE-ID');
        if (r ? rid && +this.real(this.date(r)) === +this.real(rid) : !pick) pick = block;
        block = null; continue;
      }
      if (p.name === 'BEGIN') depth++;
      block.push(line);
      if (p.name === 'END') depth--;
    }
    const uid = crypto.randomUUID().toUpperCase(), drop = ['UID', 'DTSTAMP', 'CREATED', 'LAST-MODIFIED', 'SEQUENCE', 'RRULE', 'RDATE', 'EXDATE', 'RECURRENCE-ID', 'ATTENDEE', 'ORGANIZER', 'DURATION']; depth = 0;
    const kept = pick.filter(line => {
      const p = Lines.parse(line); if (p.name === 'BEGIN') depth++;
      const top = !depth; if (p.name === 'END') depth--;
      return top ? !drop.includes(p.name) && !(p.name in set) : p.name !== 'UID' && p.name !== 'X-WR-ALARMUID';
    });
    const end = head.pop();
    return { uid, text: Lines.fold([...head, 'BEGIN:VEVENT', 'UID:' + uid, 'DTSTAMP:' + this.now(), 'CREATED:' + this.now(), ...Object.values(set).filter(Boolean), ...kept, 'END:VEVENT', end]) };
  },
  // Aendert nur die genannten Felder; alles andere (Hinweise, Apple-Felder) bleibt erhalten.
  // change(p, isMaster) liefert zusaetzliche Zeilen; drop(event) entfernt ganze Ausnahmen.
  rewrite(text, { set = {}, extra = [], dropRid = null }) {
    const out = []; let block = null, depth = 0;
    for (const line of Lines.unfold(text)) {
      const p = Lines.parse(line);
      if (!block) { if (p.name === 'BEGIN' && p.value === 'VEVENT') { block = [line]; depth = 0; } else out.push(line); continue; }
      block.push(line);
      if (p.name === 'BEGIN') depth++;
      else if (p.name === 'END' && depth) depth--;
      else if (p.name === 'END') {
        const ridLine = block.map(Lines.parse).find(x => x.name === 'RECURRENCE-ID');
        if (ridLine) { if (dropRid === null || +this.real(this.date(ridLine)) !== dropRid) out.push(...block); block = null; continue; }
        let seq = 0, d = 0; const kept = [];
        for (const b of block.slice(1, -1)) {
          const q = Lines.parse(b);
          if (q.name === 'BEGIN') d++;
          const top = d === 0;
          if (q.name === 'END') d--;
          if (top && q.name === 'SEQUENCE') { seq = +q.value || 0; continue; }
          if (top && (['DTSTAMP', 'LAST-MODIFIED'].includes(q.name) || q.name in set || (q.name === 'DURATION' && 'DTEND' in set))) continue;
          kept.push(b);
        }
        out.push('BEGIN:VEVENT', 'DTSTAMP:' + this.now(), 'LAST-MODIFIED:' + this.now(), 'SEQUENCE:' + (seq + 1), ...Object.values(set).filter(Boolean), ...extra, ...kept, 'END:VEVENT');
        block = null;
      }
    }
    return Lines.fold(out);
  }
};

// ---------- vCard ----------
const Vcard = {
  read(item) {
    const c = { item, phones: [], mails: [], addresses: [], urls: [], name: '', org: '', note: '', bday: '', first: '', last: '', photo: '', uid: '', members: [] };
    const all = Lines.unfold(item.data).map(raw => ({ raw, ...Lines.parse(raw) }));
    const label = l => { const x = all.find(y => l.group && y.group === l.group && y.name === 'X-ABLABEL'); return x ? Lines.unesc(x.value).replace(/^_\$!<(.*)>!\$_$/, '$1') : (l.params.TYPE || '').split(',').find(t => !/^(pref|voice|internet)$/i.test(t)) || ''; };
    for (const l of all) {
      const v = Lines.unesc(l.value);
      if (l.name === 'FN') c.name = v;
      else if (l.name === 'N') [c.last, c.first] = Lines.split(l.value);
      else if (l.name === 'ORG') c.org = Lines.split(l.value).filter(Boolean).join(', ');
      else if (l.name === 'TEL') c.phones.push({ raw: l.raw, value: v, label: label(l) });
      else if (l.name === 'EMAIL') c.mails.push({ raw: l.raw, value: v, label: label(l) });
      else if (l.name === 'ADR') c.addresses.push({ raw: l.raw, parts: Lines.split(l.value), value: (a => [a[2], [a[5], a[3]].filter(Boolean).join(' '), a[6]].filter(Boolean).join('\n'))(Lines.split(l.value)), label: label(l) });
      else if (l.name === 'URL') c.urls.push({ raw: l.raw, value: v, label: label(l) });
      else if (l.name === 'NOTE') c.note = v;
      else if (l.name === 'BDAY') { c.bday = v.trim().replace(/^(\d{4})-?(\d\d)-?(\d\d).*/, '$1-$2-$3'); c.noYear = c.bday.slice(0, 4) === (l.params['X-APPLE-OMIT-YEAR'] || '1604'); }
      else if (l.name === 'PHOTO' && /^(b|base64)$/i.test(l.params.ENCODING || '')) c.photo = 'data:image/jpeg;base64,' + l.value.replace(/[^A-Za-z0-9+/=]/g, '');
      else if (l.name === 'UID') c.uid = v;
      else if (l.name === 'X-ADDRESSBOOKSERVER-MEMBER') c.members.push(v.replace(/^urn:uuid:/i, ''));
      else if (l.name === 'X-ADDRESSBOOKSERVER-KIND' && /group/i.test(v)) c.group = true;
    }
    c.name = c.name || [c.first, c.last].filter(Boolean).join(' ') || c.org || (c.mails[0] || {}).value || 'Ohne Name';
    c.byFirst = c.name.trim().toLocaleLowerCase('de');
    c.sort = (c.last || c.name).trim().toLocaleLowerCase('de');
    return c;
  },
  // Geburtstag als Tag, Monat (ab 0) und Jahr (0 = unbekannt); auch ohne Jahr wie --05-04. Sonst leer.
  birth(c) {
    const p = c.bday.match(/^(?:(\d{4})|--?)-?(\d\d)-?(\d\d)/), m = p ? +p[2] - 1 : 12, d = p ? +p[3] : 0;
    return m >= 0 && m < 12 && d > 0 && d < 32 ? { d, m, y: c.noYear ? 0 : +(p[1] || 0) } : {};
  },
  // Neue Zeile fuer Telefon, E-Mail, Webseite oder Adresse mit Bezeichnung (cell, home, work ...).
  line(name, x) {
    const t = (x.label || '').toUpperCase(), type = !/^[A-Z]+$/.test(t) ? '' : t === 'IPHONE' ? ';type=IPHONE;type=CELL' : ';type=' + t;
    const value = name === 'ADR' ? [0, 1, 2, 3, 4, 5, 6].map(i => Lines.esc(x.parts[i] || '')).join(';') : Lines.esc(x.value);
    return name + (name === 'EMAIL' ? ';type=INTERNET' : '') + type + (name === 'TEL' ? ';type=VOICE' : '') + ':' + value;
  },
  group: name => { const uid = crypto.randomUUID().toUpperCase(); return { uid, text: Lines.fold(['BEGIN:VCARD', 'VERSION:3.0', 'PRODID:-//CloudDeck//DE', 'N:' + Lines.esc(name) + ';;;;', 'FN:' + Lines.esc(name), 'X-ADDRESSBOOKSERVER-KIND:group', 'UID:' + uid, 'END:VCARD']) }; },
  members(data, add, remove = []) {
    const drop = new Set(remove.map(u => u.toLowerCase())), have = new Set(), out = [];
    for (const raw of Lines.unfold(data)) {
      const p = Lines.parse(raw);
      if (p.name === 'END' || p.name === 'REV') continue;
      if (p.name === 'X-ADDRESSBOOKSERVER-MEMBER') { const u = p.value.replace(/^urn:uuid:/i, '').toLowerCase(); if (drop.has(u)) continue; have.add(u); }
      out.push(raw);
    }
    for (const u of add) if (!have.has(u.toLowerCase())) out.push('X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:' + u);
    return Lines.fold([...out, 'REV:' + new Date().toISOString().slice(0, 19) + 'Z', 'END:VCARD']);
  },
  // f: {first,last,org,note,bday,phones:[{raw?,value,label}],mails,urls?,addresses?:[{raw?,parts,label}]}; raw bleibt nur bei unveraenderter Bezeichnung
  write(f, old) {
    const base = old ? Lines.unfold(old) : ['BEGIN:VCARD', 'VERSION:3.0', 'PRODID:-//CloudDeck//DE', 'UID:' + crypto.randomUUID().toUpperCase(), 'END:VCARD'];
    const was = old ? this.read({ data: old }) : {}, e = Lines.esc, out = [], gone = new Set();
    const kinds = { TEL: f.phones, EMAIL: f.mails, URL: f.urls, ADR: f.addresses }, val = (n, x) => n === 'ADR' ? x.parts.some(Boolean) : x.value;
    const keep = new Map(Object.entries(kinds).flatMap(([n, l]) => (l || []).filter(x => x.raw && val(n, x)).map(x => [x.raw, x])));
    const full = [f.first, f.last].filter(Boolean).join(' ') || f.org || (f.mails.find(m => m.value) || {}).value || 'Ohne Name';
    let hasN = false;
    for (const raw of base) {
      const p = Lines.parse(raw);
      if (p.name === 'END') continue;
      if (p.name === 'FN') continue;
      if (p.name === 'N') { const n = p.value.match(/(?:\\.|[^;\\])*(?:;|$)/g).map(x => x.replace(/;$/, '')); out.push('N:' + [e(f.last), e(f.first), n[2] || '', n[3] || '', n[4] || ''].join(';')); hasN = true; continue; }
      if (kinds[p.name]) { const x = keep.get(raw); if (!x) { if (p.group) gone.add(p.group); continue; } out.push(raw.slice(0, raw.length - p.value.length) + (p.name === 'ADR' ? x.parts.map(e).join(';') : e(x.value))); continue; }
      if (p.name === 'ORG' && f.org !== was.org) continue;
      if (p.name === 'NOTE' && f.note !== was.note) continue;
      if (p.name === 'BDAY' && f.bday !== was.bday) continue;
      if (p.name === 'REV') continue;
      out.push(raw);
    }
    if (!hasN) out.push(`N:${e(f.last)};${e(f.first)};;;`);
    out.push('FN:' + e(full));
    if (f.org && f.org !== was.org) out.push('ORG:' + e(f.org) + ';');
    if (f.note && f.note !== was.note) out.push('NOTE:' + e(f.note));
    if (f.bday && f.bday !== was.bday) out.push('BDAY;VALUE=date:' + f.bday);
    for (const [n, l] of Object.entries(kinds)) for (const x of l || []) if (!x.raw && val(n, x)) out.push(this.line(n, x));
    return Lines.fold([...out.filter(l => { const g = Lines.parse(l).group; return !g || !gone.has(g); }), 'REV:' + new Date().toISOString().slice(0, 19) + 'Z', 'END:VCARD']);
  }
};
