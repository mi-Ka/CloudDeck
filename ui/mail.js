'use strict';
const ROLE = { inbox: 'Eingang', drafts: 'Entwürfe', sent: 'Gesendet', archive: 'Archiv', junk: 'Werbung', trash: 'Papierkorb' };
const MailView = {
  root: 1, folders: [], folder: null, uids: [], rows: [], current: null, query: '', token: 0, timer: null, contacts: null, unread: 0,

  async show(app) {
    this.side = h('nav', { class: 'side', 'aria-label': 'Postfächer' });
    this.listBox = h('div', { class: 'rows', onscroll: () => { const b = this.listBox; if (b.scrollTop + b.clientHeight > b.scrollHeight - 400) this.more(); } });
    this.title = h('h1', {});
    this.search = h('input', { type: 'search', placeholder: 'Suchen', 'aria-label': 'Mails durchsuchen', onchange: guard(() => { this.query = this.search.value.trim(); return this.load(); }) });
    this.detail = h('section', { class: 'detail' }, empty('Keine Nachricht ausgewählt'));
    app.replaceChildren(this.side,
      h('section', { class: 'list' }, h('header', {}, iconButton('back', 'Postfächer', () => pane(0), { class: 'ib phone' }), this.title,
        iconButton('refresh', 'Aktualisieren', guard(() => this.load())), iconButton('compose', 'Neue E-Mail', () => this.compose({}))), h('div', { class: 'search' }, icon('search'), this.search), this.listBox),
      this.detail);
    pane(1);
    this.listBox.replaceChildren(spinner());
    this.folders = await Imap.folders();
    const order = Object.keys(ROLE);
    this.folders.sort((a, b) => (a.role ? order.indexOf(a.role) : 9) - (b.role ? order.indexOf(b.role) : 9) || a.name.localeCompare(b.name, 'de'));
    this.folder = this.folders.find(f => f.role === 'inbox') || this.folders[0];
    this.drawSide();
    clearInterval(this.timer);
    this.timer = setInterval(() => { if (!document.hidden && !this.query && this.listBox.scrollTop < 50) this.load(true).catch(e => console.warn(e.message)); }, 60000);
    await this.load();
  },
  hide() { clearInterval(this.timer); this.token++; },
  byRole(r) { return this.folders.find(f => f.role === r); },
  label: f => ROLE[f.role] || f.name,

  drawSide() {
    this.side.replaceChildren(h('header', {}, h('h1', {}, 'Mail'), webButton(), accountButton()), h('div', { class: 'rows' }, this.folders.map(f => h('button', {
      type: 'button', class: 'nav' + (f === this.folder ? ' on' : ''), 'aria-current': f === this.folder ? 'true' : null,
      onclick: guard(() => { this.folder = f; this.query = this.search.value = ''; this.drawSide(); pane(1); return this.load(); })
    }, icon(f.role || 'folder'), h('span', {}, this.label(f)), f.role === 'inbox' && this.unread ? h('b', { class: 'count' }, String(this.unread)) : null))));
  },
  async badge() { this.unread = await Native.call('badge'); this.drawSide(); },

  async load(quiet) {
    const token = ++this.token;
    this.title.textContent = this.label(this.folder);
    if (!quiet) this.listBox.replaceChildren(spinner());
    const uids = await Imap.search(this.folder.raw, this.query);
    const rows = await Imap.list(this.folder.raw, uids.slice(0, Math.max(40, quiet ? Math.min(this.rows.length, 200) : 0)));
    if (token !== this.token) return;
    this.uids = uids; this.rows = rows; this.loading = false;
    this.next = Math.max(40, quiet ? Math.min(uids.length, Math.min(this.rows.length, 200)) : 0);
    this.drawRows();
    this.badge().catch(e => console.warn(e.message));
  },
  async more() {
    if (this.loading || !this.next || this.next >= this.uids.length) return;
    this.loading = true;
    const token = this.token;
    try {
      const rows = await Imap.list(this.folder.raw, this.uids.slice(this.next, this.next + 40));
      if (token !== this.token) return;
      this.next += 40; this.rows.push(...rows);
      this.listBox.append(...rows.map(r => this.row(r)));
    } catch (e) { fail(e); } finally { this.loading = false; }
  },
  when(d) {
    const n = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()), diff = Math.round((day(n) - day(d)) / 864e5);
    return diff === 0 ? d.toLocaleTimeString('de', { hour: '2-digit', minute: '2-digit' }) : diff === 1 ? 'Gestern' : diff > 1 && diff < 7 ? d.toLocaleDateString('de', { weekday: 'long' }) : d.toLocaleDateString('de', { day: '2-digit', month: '2-digit', year: '2-digit' });
  },
  row(m) {
    const who = this.folder.role === 'sent' || this.folder.role === 'drafts' ? m.to : m.from;
    return h('button', { type: 'button', class: 'mail' + (m.seen ? '' : ' unread') + (this.current && this.current.uid === m.uid && this.current.folder === this.folder ? ' on' : ''), 'data-uid': m.uid, onclick: guard(() => this.openMail(m)) },
      h('span', { class: 'dot', 'aria-label': m.seen ? null : 'Ungelesen' }),
      h('span', { class: 'who' }, who.map(a => a.name || a.mail).join(', ') || 'Unbekannt'), h('time', {}, m.attach && icon('clip'), this.when(m.date)),
      h('span', { class: 'subject' }, m.flagged && h('span', { class: 'flagged' }, icon('flag')), m.subject || 'Kein Betreff'), h('span', { class: 'preview' }, m.preview));
  },
  drawRows() { this.listBox.replaceChildren(...(this.rows.length ? this.rows.map(r => this.row(r)) : [empty(this.query ? 'Keine Treffer' : 'Keine E-Mails')])); },
  redraw(m) { const old = this.listBox.querySelector(`[data-uid="${m.uid}"]`); if (old) old.replaceWith(this.row(m)); },

  async openMail(m) {
    const folder = this.folder;
    this.current = { ...m, folder };
    for (const e of this.listBox.querySelectorAll('.on')) e.classList.remove('on');
    this.redraw(m);
    this.detail.replaceChildren(spinner()); pane(2);
    let msg;
    try { msg = await Imap.message(folder.raw, m.uid); } catch (e) { this.detail.replaceChildren(empty(e.message)); throw e; }
    if (!this.current || this.current.uid !== m.uid || this.current.folder !== folder) return;
    this.render(m, msg, false);
    if (!m.seen) await this.mark(m, folder, '\\Seen', 'seen', true);
  },
  async mark(m, folder, flag, key, on) {
    await Imap.flag(folder.raw, [m.uid], flag, on);
    m[key] = on; this.redraw(m);
    if (key === 'seen') await this.badge();
  },

  render(m, msg, remote) {
    const folder = this.folder, from = Mime.addresses(msg.headers.from), to = Mime.addresses(msg.headers.to), cc = Mime.addresses(msg.headers.cc);
    const names = l => l.map(a => a.name ? `${a.name} <${a.mail}>` : a.mail).join(', ');
    const html = msg.html !== null ? msg.html : textToHtml(msg.text || '');
    const hasRemote = msg.html !== null && /(?:src|background|srcset)\s*=\s*["']?\s*(?:https?:)?\/\/|url\(\s*["']?\s*(?:https?:)?\/\//i.test(html);
    const files = msg.files.filter(f => !(f.cid && html.includes('cid:' + f.cid)));
    const frame = h('iframe', { class: 'body', title: 'Nachrichtentext' });
    // Ohne allow-scripts laeuft in E-Mails niemals Code; same-origin nur, um Hoehe und Links zu lesen.
    frame.setAttribute('sandbox', 'allow-same-origin');
    const fit = () => { const d = frame.contentDocument; if (d && d.body) { frame.style.height = '0'; frame.style.height = Math.max(d.documentElement.scrollHeight, d.body.scrollHeight) + 4 + 'px'; } };
    frame.addEventListener('load', () => {
      const d = frame.contentDocument;
      d.addEventListener('click', e => {
        const a = e.target.closest && e.target.closest('a[href],area[href]');
        if (!a) return;
        e.preventDefault();
        const url = a.getAttribute('href').trim();
        if (/^mailto:/i.test(url)) { const u = new URL(url); this.compose({ to: decodeURIComponent(u.pathname), subject: u.searchParams.get('subject') || '' }); }
        else if (/^https?:/i.test(url)) Native.call('open', { url }).catch(fail);
      });
      d.addEventListener('load', fit, true);
      fit();
    });
    frame.srcdoc = this.clean(html, msg.files, remote);
    const act = (name, label, fn) => iconButton(name, label, guard(fn));
    const special = r => this.byRole(r) && folder.role !== r;
    const move = h('select', { 'aria-label': 'Bewegen', title: 'Bewegen', onchange: guard(() => this.moveTo(m, folder, this.folders[+move.value])) }, h('option', { value: '' }, 'Bewegen …'), this.folders.map((f, i) => f !== folder && h('option', { value: String(i) }, this.label(f))));
    this.detail.replaceChildren(
      h('header', { class: 'tools' }, iconButton('back', 'Zurück', () => pane(1), { class: 'ib phone' }),
        special('archive') && act('archive', 'Archivieren', () => this.moveTo(m, folder, this.byRole('archive'))),
        act('trash', 'Löschen', () => this.trash(m, folder)), move, h('i', { class: 'gap' }),
        act('flag', 'Markierung umschalten', () => this.mark(m, folder, '\\Flagged', 'flagged', !m.flagged)), act('unread', 'Als ungelesen markieren', () => this.mark(m, folder, '\\Seen', 'seen', false)),
        act('reply', 'Antworten', () => this.answer(m, msg, folder, 'reply')), act('replyAll', 'Allen antworten', () => this.answer(m, msg, folder, 'all')), act('forward', 'Weiterleiten', () => this.answer(m, msg, folder, 'forward'))),
      h('div', { class: 'scroll' }, h('h2', { class: 'subjectline' }, m.subject || 'Kein Betreff'),
        h('div', { class: 'sender' }, avatar((from[0] || {}).name || (from[0] || {}).mail || '?'), h('div', {}, h('strong', {}, names(from)), h('div', {}, 'An: ' + (names(to) || '–')), cc.length ? h('div', {}, 'Kopie: ' + names(cc)) : null), h('time', {}, m.date.toLocaleString('de', { dateStyle: 'medium', timeStyle: 'short' }))),
        hasRemote && !remote ? h('div', { class: 'notice' }, 'Bilder aus dem Internet sind blockiert, damit der Absender nicht sieht, dass du die Mail geöffnet hast.', h('button', { type: 'button', class: 'link', onclick: () => this.render(m, msg, true) }, 'Bilder laden')) : null,
        files.length ? h('div', { class: 'files' }, files.map(f => h('button', { type: 'button', onclick: guard(async () => { if (await Native.call('save', { name: f.name, type: f.type, data: btoa(f.bin) })) toast('Gespeichert: ' + f.name); }) }, icon('clip'), h('span', {}, f.name), h('small', {}, f.bin.length < 1048576 ? Math.ceil(f.bin.length / 1024) + ' KB' : (f.bin.length / 1048576).toFixed(1).replace('.', ',') + ' MB')))) : null,
        frame));
  },
  clean(html, files, remote) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,iframe,frame,frameset,object,embed,applet,meta,link,base,form input,form button,form select,form textarea').forEach(e => e.remove());
    for (const e of doc.querySelectorAll('*')) for (const a of [...e.attributes]) if (/^on/i.test(a.name) || (/^(href|src|action|xlink:href)$/i.test(a.name) && /^\s*(javascript|vbscript|file):/i.test(a.value))) e.removeAttribute(a.name);
    for (const i of doc.querySelectorAll('img')) {
      const src = (i.getAttribute('src') || '').trim(), f = /^cid:/i.test(src) && files.find(x => x.cid && x.cid === decodeURIComponent(src.slice(4)));
      if (f && /^image\/(?!svg)/.test(f.type)) i.src = `data:${f.type};base64,${btoa(f.bin)}`;
      else if (!remote && !/^data:/i.test(src)) { i.removeAttribute('src'); i.removeAttribute('srcset'); }
    }
    const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:${remote ? ' https: http:' : ''}; font-src 'none'; form-action 'none'`;
    return `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width"><style>:root{color-scheme:light}html{background:#fff;overflow-y:hidden}body{margin:16px;font:15px/1.5 "Segoe UI",Roboto,system-ui,sans-serif;color:#1d1d1f;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}</style>${[...doc.querySelectorAll('head style')].map(s => s.outerHTML).join('')}</head>${doc.body.outerHTML}</html>`;
  },
  gone(m, folder) {
    if (folder !== this.folder) return;
    this.uids = this.uids.filter(u => u !== m.uid); this.rows = this.rows.filter(r => r.uid !== m.uid); this.next = Math.max(0, this.next - 1);
    const e = this.listBox.querySelector(`[data-uid="${m.uid}"]`); if (e) e.remove();
    if (this.current && this.current.uid === m.uid) { this.current = null; this.detail.replaceChildren(empty('Keine Nachricht ausgewählt')); pane(1); }
    if (!this.rows.length) this.drawRows();
  },
  async moveTo(m, folder, target) { if (!target) return; await Imap.move(folder.raw, [m.uid], target.raw); this.gone(m, folder); toast('Bewegt nach ' + this.label(target)); await this.badge(); },
  async trash(m, folder) {
    const bin = this.byRole('trash');
    if (bin && folder !== bin) return this.moveTo(m, folder, bin);
    if (!await confirmDialog('Endgültig löschen?', 'Diese E-Mail kann danach nicht wiederhergestellt werden.', 'Löschen')) return;
    await Imap.erase(folder.raw, [m.uid]); this.gone(m, folder);
  },

  answer(m, msg, folder, kind) {
    const me = Setup.account.mail.toLowerCase(), from = Mime.addresses(msg.headers['reply-to'] || msg.headers.from), show = l => l.map(a => a.name ? `"${a.name.replace(/"/g, '')}" <${a.mail}>` : a.mail).join(', ');
    const own = a => a.mail.toLowerCase() === me, text = msg.text !== null ? msg.text : this.plain(msg.html || '');
    const sender = Mime.addresses(msg.headers.from).map(a => a.name || a.mail).join(', '), prefix = kind === 'forward' ? 'Fwd: ' : 'Re: ';
    const subject = new RegExp(kind === 'forward' ? '^(fwd?|wg):' : '^(re|aw):', 'i').test(m.subject) ? m.subject : prefix + m.subject;
    if (kind === 'forward') return this.compose({ subject, files: msg.files.map(f => ({ ...f })), text: `\n\n---------- Weitergeleitete Nachricht ----------\nVon: ${show(from)}\nDatum: ${m.date.toLocaleString('de')}\nBetreff: ${m.subject}\nAn: ${show(Mime.addresses(msg.headers.to))}\n\n${text}` });
    const to = kind === 'all' ? [...from, ...Mime.addresses(msg.headers.to)].filter((a, i, l) => !own(a) && l.findIndex(b => b.mail.toLowerCase() === a.mail.toLowerCase()) === i) : from;
    this.compose({ to: show(to.length ? to : from), cc: kind === 'all' ? show(Mime.addresses(msg.headers.cc).filter(a => !own(a))) : '', subject, inReplyTo: msg.headers['message-id'],
      references: [msg.headers.references, msg.headers['message-id']].filter(Boolean).join(' '), text: `\n\nAm ${m.date.toLocaleString('de', { dateStyle: 'medium', timeStyle: 'short' })} schrieb ${sender}:\n${text.replace(/\s+$/, '').replace(/^/gm, '> ')}`,
      sent: () => this.mark(m, folder, '\\Answered', 'answered', true) });
  },
  plain(html) {
    const d = new DOMParser().parseFromString(html, 'text/html');
    d.querySelectorAll('script,style').forEach(e => e.remove());
    d.querySelectorAll('br').forEach(e => e.replaceWith('\n')); d.querySelectorAll('p,div,tr,li,h1,h2,h3').forEach(e => e.append('\n'));
    return d.body.textContent.replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  },

  compose(init) {
    const files = init.files || [], known = h('datalist', { id: 'known' });
    const input = (label, value, type = 'text') => h('input', { type, value: value || '', 'aria-label': label, list: type === 'text' && label !== 'Betreff' ? 'known' : null });
    const to = input('An', init.to), cc = input('Kopie', init.cc), bcc = input('Blindkopie', ''), subject = input('Betreff', init.subject), text = h('textarea', { 'aria-label': 'Nachricht', value: init.text || '' });
    const first = [to.value, cc.value, subject.value, text.value].join('\0'), box = h('div', { class: 'files' });
    const draw = () => box.replaceChildren(...files.map((f, i) => h('button', { type: 'button', title: 'Anhang entfernen', onclick: () => { files.splice(i, 1); draw(); } }, icon('clip'), h('span', {}, f.name), icon('close'))));
    const picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: guard(async () => { for (const f of picker.files) files.push({ name: f.name, type: f.type, bin: bytesToBin(new Uint8Array(await f.arrayBuffer())) }); picker.value = ''; draw(); }) });
    draw();
    const field = (l, i) => h('label', { class: 'line' }, l, i);
    const discard = async () => { if ([to.value, cc.value, subject.value, text.value].join('\0') === first && !bcc.value || await confirmDialog('Entwurf verwerfen?', 'Die Nachricht wird nicht gespeichert.', 'Verwerfen')) close(); };
    const close = dialog('Neue E-Mail', h('div', { class: 'compose' }, field('An:', to), field('Kopie:', cc), field('Blindkopie:', bcc), field('Betreff:', subject), box, text, picker, known), [
      { text: 'Anhang', run: () => { picker.click(); return false; } }, { text: 'Abbrechen', run: () => { discard(); return false; } },
      { text: 'Senden', kind: 'primary', run: async () => {
        const list = [to, cc, bcc].map(i => Mime.addresses(i.value));
        for (const [i, l] of [[to, list[0]], [cc, list[1]], [bcc, list[2]]]) if (i.value.trim() && (!l.length || l.some(a => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(a.mail)))) throw new Error('Bitte prüfe die Adresse: ' + i.value);
        const rcpt = [...new Set(list.flat().map(a => a.mail))];
        if (!rcpt.length) throw new Error('Bitte gib mindestens einen Empfänger an.');
        if (files.reduce((n, f) => n + f.bin.length, 0) > 20 * 1048576 * 0.73) throw new Error('Die Anhänge sind zu groß. iCloud Mail erlaubt höchstens 20 MB pro Nachricht.');
        const data = Mime.build({ from: { name: Setup.account.name, mail: Setup.account.mail }, to: list[0], cc: list[1], subject: subject.value, text: text.value, files, inReplyTo: init.inReplyTo, references: init.references });
        await Native.call('smtp', { from: Setup.account.mail, to: rcpt, data: btoa(data) });
        toast('E-Mail gesendet');
        // Ab hier ist die Mail unterwegs: Fehler nur melden, das Fenster nicht zum erneuten Senden offen lassen.
        (async () => { const s = this.byRole('sent'); if (s) await Imap.append(s.raw, '\\Seen', data); if (init.sent) await init.sent(); })().catch(e => toast('Gesendet, aber nicht unter „Gesendet“ abgelegt: ' + e.message, true));
      } }], () => { discard(); return false; });
    (init.to ? text : to).focus(); text.setSelectionRange(0, 0);
    this.contacts = this.contacts || Dav.contacts().then(r => r.cards.map(c => Vcard.read(c)).flatMap(c => c.mails.map(m => `"${c.name.replace(/"/g, '')}" <${m.value}>`)));
    this.contacts.then(l => known.replaceChildren(...l.map(value => h('option', { value }))), e => { this.contacts = null; console.warn(e.message); });
  }
};
