'use strict';
const ROLE = { inbox: 'Eingang', drafts: 'Entwürfe', sent: 'Gesendet', junk: 'Spam', trash: 'Papierkorb', archive: 'Archiv' };
// Filter wie auf dem iPhone. key: Suchausdruck fuer den Mailserver; innerhalb der ersten beiden Gruppen gilt „oder“.
const FILTER = [
  ['Einschließlich', { unseen: ['unread', 'Ungelesen', () => 'UNSEEN'], flagged: ['flag', 'Markiert', () => 'FLAGGED'] }],
  ['Adressiert', { to: ['user', 'An: Mich', () => 'TO ' + Imap.quote(Setup.account.mail)], cc: ['reply', 'Kopie: An mich', () => 'CC ' + Imap.quote(Setup.account.mail)] }],
  ['', { files: ['clip', 'Nur E-Mails mit Anhängen', () => 'HEADER Content-Type "multipart/mixed"'], vip: ['star', 'Nur von VIP', () => Imap.any(Object.keys(MailView.vips).map(m => 'FROM ' + Imap.quote(m)))], today: ['cal', 'Nur heute gesendete E-Mails', () => { const d = new Date(); return `SENTSINCE ${d.getDate()}-${'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[d.getMonth()]}-${d.getFullYear()}`; }] }]
];
const FACES = ['#c98a12', '#b856b0', '#5b7fc7', '#7d5ce0', '#cf7431', '#2f8f83', '#c4505f', '#4c8a3f'];
// Apple gibt seine Kategorien nicht ueber IMAP heraus. CloudDeck sortiert deshalb selbst nach Absender, Betreff und Kopfzeilen.
const CATS = { primary: ['user', 'Primär'], buy: ['cart', 'Transaktionen'], updates: ['chat', 'Updates'], promo: ['horn', 'Werbeaktionen'] };
const WORDS = {
  buy: /bestell|rechnung|quittung|beleg\b|zahlung|bezahlt|liefer|versandt|versendet|unterwegs|zugestellt|paket|sendung|buchung|reservierung|ticket|abrechnung|kontoauszug|lastschrift|erstattung|retoure|\border\b|invoice|receipt|payment|shipp(ed|ing)|deliver(y|ed)|booking|refund/i,
  promo: /\d ?%|rabatt|\bsale\b|angebot|gutschein|\bdeals?\b|\bspar|gratis|geschenk|nur (noch )?(heute|bis)|aktion\b|black friday|cyber monday|\boffers?\b|discount|coupon|voucher|\bsave\b/i,
  promoFrom: /^(marketing|promo(tion)?s?|angebote?|offers?|deals|shop|sale)\b/i, robot: /^(no|do-?not|nicht)[-_.]?(reply|antworten)|^(notifications?|notify|automated|mailer|alerts?|updates?|news(letter)?)\b/i
};
const num = n => n.toLocaleString('de');
const MailView = {
  folders: [], folder: null, uids: [], rows: [], current: null, query: '', filter: '', token: 0, timer: null, contacts: null, unread: 0,
  sel: new Set(), anchor: null, picking: false, drag: null, cat: '', known: new Map(), catUnread: {}, counted: 0, run: null,
  flagged: { role: 'flagged', raw: Imap.ALL, virtual: true, name: 'Markiert', unread: 0, count: 0 },

  async show(app) {
    this.ready = false; this.swipe = null; this.notice = '';
    this.side = h('nav', { class: 'side', 'aria-label': 'Postfächer' }); this.sideRows = h('div', { class: 'rows' });
    this.listBox = h('div', { class: 'rows', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Nachrichten', onkeydown: e => this.keys(e), onscroll: () => { const b = this.listBox; if (b.scrollTop + b.clientHeight > b.scrollHeight - 400) this.more(); } });
    this.pull = new Pull(this.listBox, () => this.refresh(), () => !this.swipe && !this.drag && !!this.folder && !document.querySelector('.menu'));
    this.title = h('h1', {}); this.info = h('div', { class: 'info' });
    this.search = h('input', { type: 'search', placeholder: 'Suchen', 'aria-label': 'Mails durchsuchen', onchange: guard(() => { this.query = this.search.value.trim(); return this.load(); }) });
    this.filterButton = iconButton('filter', 'Filter', guard(() => { this.filter = this.filter ? '' : this.filterKeys(); return this.load(); }));
    this.allButton = h('button', { type: 'button', class: 'pill touch', onclick: () => { this.sel = new Set(this.sel.size === this.rows.length ? [] : this.rows.map(r => r.uid)); this.selectionChanged(); } });
    this.cats = h('div', { class: 'cats', role: 'group', 'aria-label': 'Kategorien' });
    this.pickButton = h('button', { type: 'button', class: 'pill touch', onclick: () => this.pick(!this.picking) }, 'Auswählen');
    this.bulk = h('div', { class: 'bulk' });
    this.detail = h('section', { class: 'detail' });
    this.side.append(h('header', {}, sideToggle('desk'), h('h1', { class: 'phone' }, 'Postfächer'), h('i', { class: 'gap' }), viewMenu(() => this.load(), () => this.gearItems())), this.sideRows, grip('side'));
    app.replaceChildren(this.side,
      h('section', { class: 'list' }, h('header', {}, iconButton('back', 'Postfächer', () => pane(0), { class: 'ib phone' }), sideToggle('back'), h('div', { class: 'search' }, icon('search'), this.search), iconButton('compose', 'Neue E-Mail', () => this.compose({}), { class: 'ib phone' })),
        h('div', { class: 'head' }, h('div', {}, this.title, this.info), this.allButton, this.pickButton, this.filterButton), this.cats, this.listBox, this.bulk, grip('list')),
      this.detail);
    this.filter = this.query = this.cat = ''; this.clearDetail();
    pane(1);
    this.listBox.replaceChildren(spinner());
    this.folders = []; this.folder = null; this.uids = []; this.rows = [];
    await this.restore();
    return this.resume();
  },
  // Eingang vom letzten Mal: steht sofort da, der Abgleich folgt.
  async restore() {
    const old = await Cache.get('post'); if (!old || !old.folders.length) return;
    this.folders = old.folders; this.folder = this.byRole('inbox') || this.folders[0]; this.uids = old.uids; this.rows = old.rows.map(r => ({ ...r, date: new Date(r.date) })); this.next = this.rows.length;
    this.unread = old.unread; this.catUnread = old.cats; this.flagged.count = old.flagged; Imap.sources = this.sourcesOf();
    this.drawTitle(); this.drawSide(); this.drawRows(); this.drawInfo();
  },
  keep() {
    if (!this.folder || this.folder.role !== 'inbox' || this.query || this.filter || this.cat || !this.next) return;
    Cache.set('post', { folders: this.folders.map(f => ({ ...f })), uids: this.uids, rows: this.rows.slice(0, 40), unread: this.unread, cats: this.catUnread, flagged: this.flagged.count });
  },
  async resume() {
    const run = this.run = {}, known = !!this.folder;
    clearInterval(this.timer);
    this.timer = setInterval(() => { if (this.folder && !document.hidden && !this.query && !this.filter && !this.folder.virtual && !this.drag && !this.swipe && !this.pull.held && !this.pull.busy && !document.querySelector('.menu') && this.listBox.scrollTop < 50) this.load(true).catch(e => console.warn(e.message)); }, 60000);
    if (known) {
      this.ready = true; const opened = await this.openWanted().catch(fail); if (run !== this.run) return;
      if (opened || !this.rows.length || this.listBox.scrollTop < 50 || this.sorting) await this.load(true); else this.badge().catch(e => console.warn(e.message));
      if (run !== this.run) return;
      if (Date.now() - this.counted < 300000) return;
      await this.loadFolders(); if (run !== this.run) return;
      if (!this.folder.virtual && !this.folders.includes(this.folder)) { this.folder = this.byRole('inbox') || this.folders[0]; await this.load(); }
      this.drawSide();
    } else {
      await this.loadFolders(); if (run !== this.run) return;
      this.folder = this.byRole('inbox') || this.folders[0]; this.drawSide();
      await this.load(); if (run !== this.run) return;
      this.ready = true; await this.openWanted();
    }
    this.counted = Date.now(); this.countAll().then(() => this.keep()).catch(e => console.warn(e.message));
  },
  // Mail aus einer angetippten Benachrichtigung. Sie wird direkt ueber ihre Nummer geholt: Die Liste kann noch alt sein oder gerade
  // von einem anderen Ladevorgang abgeloest werden. Liefert true, wenn danach die Liste abzugleichen ist.
  // Statt der Nummer kann auch ein Text kommen: Absender, Betreff und Uhrzeit einer Mail, die auf der iCloud-Startseite angeklickt wurde.
  async openWanted() {
    const uid = await Native.call('wanted'), inbox = this.byRole('inbox'), find = typeof uid === 'string' && uid ? JSON.parse(uid) : null; if (!uid) return false;
    const mine = this.wanting = {}, run = this.run, old = () => mine !== this.wanting || run !== this.run;
    closeMenu(); this.closeSwipe(true); if (this.picking) this.pick(false);
    if (this.folder !== inbox || this.cat || this.query || this.filter) {
      this.token++; this.folder = inbox; this.cat = this.query = this.filter = this.search.value = ''; this.anchor = null;
      this.uids = []; this.rows = []; this.next = 0; this.sorting = this.loading = false; this.listBox.replaceChildren(spinner()); this.drawSide(); this.drawTitle(); this.drawCats();
    }
    let m = find ? this.pickRow(find, this.rows, true) : this.rows.find(r => r.uid === uid);
    if (!m) { this.clearDetail(); this.detail.replaceChildren(this.toolbar([]), spinner()); pane(2); }
    try {
      if (find && !m) {
        const hit = await this.seek(find, inbox, old); if (old()) return false;
        if (hit && hit.folder !== inbox) { this.token++; this.folder = hit.folder; this.uids = []; this.rows = []; this.next = 0; this.listBox.replaceChildren(spinner()); this.drawSide(); this.drawTitle(); this.drawCats(); }
        m = hit && hit.m;
      }
      for (let i = 0; !find && !m && i < 5; i++) {
        if (i) await new Promise(r => setTimeout(r, 500 * i));
        await Imap.run(inbox.raw, 'NOOP'); // erst danach kennt eine laenger offene Verbindung neue Mails
        m = (await Imap.list(inbox.raw, [uid])).find(r => r.uid === uid);
        if (old()) return false;
      }
    } catch (e) { if (!old()) { this.clearDetail(); pane(1); } throw e; }
    if (m) await this.openMail(m); else { this.clearDetail(); pane(1); toast(find ? 'Diese E-Mail wurde nicht gefunden.' : 'Diese E-Mail ist nicht mehr im Eingang.'); }
    return !old();
  },
  // Passende Zeile aussuchen. sure: nur, wenn Absender und Uhrzeit stimmen und es genau eine ist.
  pickRow(find, rows, sure) {
    const plain = s => (s || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/^((re|aw|fwd?|wg)\s*:\s*)+/, '').replace(/^(kein betreff|ohne betreff|no subject)$/, '');
    const who = plain(find.from), clock = find.time.match(/^(\d{1,2})[:.](\d\d)(?:\s*([ap])\.?m)?/i);
    let hits = rows.filter(r => plain(r.subject) === plain(find.subject));
    const from = hits.filter(r => r.from.some(a => plain(a.name) === who || plain(a.mail) === who));
    if (from.length) hits = from; else if (sure) return; // iCloud kann den Namen aus den Kontakten zeigen
    if (clock) {
      const at = (clock[3] ? +clock[1] % 12 + (/p/i.test(clock[3]) ? 12 : 0) : +clock[1]) * 60 + +clock[2];
      const near = hits.filter(r => Math.abs(r.date.getHours() * 60 + r.date.getMinutes() - at) <= 5 && Date.now() - r.date < 2 * 864e5);
      if (near.length) hits = near; else if (sure) return;
    }
    return sure ? (hits.length === 1 ? hits[0] : undefined) : hits[find.skip] || hits[0];
  },
  // Erst die neuesten Mails im Eingang, dann der ganze Eingang, zuletzt die anderen Ordner: Die Startseite kann auch einen davon zeigen.
  async seek(find, inbox, old) {
    await Imap.run(inbox.raw, 'NOOP');
    const words = (find.subject || find.from).replace(/^((re|aw|fwd?|wg)\s*:\s*)+/i, '');
    for (const folder of [inbox, ...this.folders.filter(f => f !== inbox && !['trash', 'junk', 'drafts'].includes(f.role))]) {
      const tries = folder === inbox ? [() => Imap.search(folder.raw, '')] : []; tries.push(() => Imap.search(folder.raw, words));
      for (const uids of tries) {
        const m = this.pickRow(find, await Imap.list(folder.raw, (await uids()).slice(0, 60))); if (old()) return;
        if (m) return { m, folder };
      }
    }
  },
  hide() { this.keep(); this.run = null; this.ready = this.loading = false; this.closeSwipe(true); clearInterval(this.timer); clearTimeout(this.flagTimer); this.token++; closeMenu(); },
  back() { if (!this.picking) return false; this.pick(false); return true; },
  byRole(r) { return this.folders.find(f => f.role === r); },
  label: f => ROLE[f.role] || f.name,
  here() { return this.cat === 'vip' ? 'VIP' : this.cat ? CATS[this.cat][1] : this.label(this.folder); },

  // ----- Postfaecher -----
  async loadFolders() {
    const old = this.folders, order = Object.keys(ROLE);
    // Vorhandene Objekte weiterverwenden: offene Ansichten und Dialoge vergleichen Ordner per Objekt.
    this.folders = (await Imap.folders()).map(f => { const o = old.find(x => x.raw === f.raw); return o ? Object.assign(o, f) : { ...f, unread: 0 }; });
    this.folders.sort((a, b) => (a.role ? order.indexOf(a.role) : 9) - (b.role ? order.indexOf(b.role) : 9) || a.name.localeCompare(b.name, 'de'));
    Imap.sources = this.sourcesOf();
  },
  sourcesOf() { return this.folders.filter(f => f.role !== 'trash' && f.role !== 'junk').map(f => f.raw); },
  async countAll() {
    const token = this.side;
    for (const f of this.folders) {
      if (f.role === 'inbox' || f.role === 'sent' || f.role === 'drafts') continue;
      const n = await Imap.unseen(f.raw).catch(() => 0);
      if (token !== this.side || !this.side.isConnected) return;
      if (n !== f.unread) { f.unread = n; this.drawSide(); }
    }
    await this.countFlags();
  },
  async countFlags() { const n = await Imap.countFlagged(); if (n !== this.flagged.count) { this.flagged.count = n; this.drawSide(); } },
  flagsChanged() { clearTimeout(this.flagTimer); this.flagTimer = setTimeout(() => this.countFlags().catch(e => console.warn(e.message)), 1200); },
  async recount(...folders) { for (const f of folders) if (f && !f.virtual && f.role !== 'inbox' && f.role !== 'sent' && f.role !== 'drafts') f.unread = await Imap.unseen(f.raw).catch(() => f.unread); this.drawSide(); },
  navRow(f, cat = '') {
    const on = f === this.folder && cat === this.cat, label = cat === 'vip' ? 'VIP' : cat ? CATS[cat][1] : this.label(f), sign = cat === 'vip' ? 'star' : cat ? CATS[cat][0] : f.role || 'folder';
    const unread = cat ? this.catUnread[cat] : f.virtual ? f.count : f.role === 'inbox' ? this.unread : f.unread, can = () => this.drag && !cat && !f.virtual && f !== this.folder;
    return h('button', {
      type: 'button', class: 'nav' + (on ? ' on' : '') + (cat && cat !== 'vip' ? ' child' : '') + (cat === 'vip' ? ' vip' : ''), 'aria-current': on ? 'true' : null, title: label,
      onclick: guard(() => { this.folder = f; this.cat = cat; this.filter = this.query = this.search.value = ''; this.pick(false); this.clearDetail(); this.drawSide(); pane(1); return this.load(); }),
      oncontextmenu: e => { e.preventDefault(); if ((f.role === 'trash' || f.role === 'junk') && !cat) openMenu(e.clientX, e.clientY, [{ icon: f.role === 'trash' ? 'bin' : 'junk', text: `„${label}“ leeren …`, danger: true, run: () => this.empty(f) }]); if (!f.role) openMenu(e.clientX, e.clientY, [{ icon: 'compose', text: 'Ordner umbenennen …', run: () => this.renameFolder(f) }, { icon: 'plus', text: 'Neuer Ordner …', run: () => this.newFolder() }]); },
      ondragover: e => { if (can()) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; e.currentTarget.classList.add('drop'); } },
      ondragleave: e => e.currentTarget.classList.remove('drop'),
      ondrop: guard(async e => { e.preventDefault(); e.currentTarget.classList.remove('drop'); if (!can()) return; const ms = this.drag; this.drag = null; await this.moveTo(ms, this.folder, f); })
    }, icon(sign), h('span', {}, label), unread ? h('b', { class: 'count' }, num(unread)) : null);
  },
  // Kategorien ueber der Liste (Handy), wie in Apples Mail-App
  drawCats() {
    const inbox = this.byRole('inbox'); this.cats.hidden = !inbox || this.folder !== inbox || this.cat === 'vip' || !Pref.get('mail-kategorien', true); if (this.cats.hidden) return;
    this.cats.inert = this.picking;
    this.cats.replaceChildren(...[...Object.entries(CATS), ['', ['inbox', 'Alle E-Mails']]].map(([c, [i, text]]) => {
      const n = c && this.catUnread[c];
      return h('button', { type: 'button', class: 'c-' + (c || 'all') + (c === this.cat ? ' on' : ''), 'aria-pressed': String(c === this.cat), 'aria-label': text + (n ? `, ${num(n)} ungelesen` : ''), onclick: guard(() => { if (c === this.cat) return; this.cat = c; this.filter = this.query = this.search.value = ''; this.drawSide(); return this.load(); }) }, icon(i), c === this.cat ? h('span', {}, text) : n ? h('i') : null);
    }));
  },
  drawTitle() { this.title.textContent = this.picking && this.sel.size ? num(this.sel.size) + ' ausgewählt' : this.here(); },
  // Zuletzt gewaehlter Filter; der Knopf schaltet ihn ein und aus.
  get wish() { const w = Pref.get('mail-filter', {}), some = Object.keys(w).filter(k => w[k] && (k !== 'vip' || Object.keys(this.vips).length)); return some.length ? some : ['unseen']; },
  filterKeys() { return FILTER.map(([title, set]) => { const on = Object.keys(set).filter(k => this.wish.includes(k)).map(k => set[k][2]()); return title && on.length ? Imap.any(on) : on.join(' '); }).filter(Boolean).join(' '); },
  filterNames() { return FILTER.flatMap(([, set]) => Object.entries(set)).filter(([k]) => this.wish.includes(k)).map(([, x]) => x[1].replace(/^Nur (von )?/, '').replace(/^heute/, 'Heute')).join(', '); },
  askFilter() {
    const now = Object.fromEntries(this.wish.map(k => [k, true])), noVip = !Object.keys(this.vips).length;
    const body = h('div', { class: 'event' }, FILTER.map(([title, set]) => [title ? h('h3', {}, title) : null, h('div', { class: 'box' + (title ? '' : ' apart') }, Object.entries(set).map(([k, [i, text]]) => h('label', { class: 'line f-' + k }, icon(i), h('span', {}, text), h('input', { type: 'checkbox', class: title ? 'mark' : 'switch', role: title ? null : 'switch', checked: !!now[k], disabled: k === 'vip' && noVip, onchange: e => { now[k] = e.currentTarget.checked; } }))))]),
      noVip ? h('p', { class: 'muted' }, 'VIP: Lange auf eine Mail drücken oder Rechtsklick, dann „Absender zu VIP hinzufügen“.') : null);
    const apply = () => { const any = Object.values(now).some(Boolean); if (any) Pref.set('mail-filter', now); this.filter = any ? this.filterKeys() : ''; this.load().catch(fail); };
    dialog('Filter', body, [{ text: 'Fertig', kind: 'primary', run: apply }], apply, true);
  },
  drawSide() {
    this.drawCats();
    const top = this.sideRows.scrollTop, own = this.folders.filter(f => !f.role);
    const inbox = this.byRole('inbox'), views = f => f !== inbox ? [] : [...(Pref.get('mail-kategorien', true) ? Object.keys(CATS).map(c => this.navRow(f, c)) : []), this.navRow(f, 'vip'), this.navRow(this.flagged)];
    this.sideRows.replaceChildren(...this.folders.filter(f => f.role).flatMap(f => [this.navRow(f), ...views(f)]),
      h('div', { class: 'section' }, h('h2', {}, 'Ordner'), iconButton('plus', 'Neuer Ordner', () => this.newFolder())), ...own.map(f => this.navRow(f)));
    this.sideRows.scrollTop = top;
  },
  checkName(name, sep) { if (sep && name.includes(sep)) throw new Error(`Der Name darf kein „${sep}“ enthalten.`); return Imap.utf7enc(name); },
  newFolder(done) {
    askText('Neuer Ordner', 'Name', '', 'Anlegen', async name => {
      const raw = this.checkName(name, this.folders[0].sep);
      if (this.folders.some(f => f.raw.toLowerCase() === raw.toLowerCase())) throw new Error('Diesen Ordner gibt es schon.');
      await Imap.create(raw); await this.refreshFolders(); toast('Ordner angelegt: ' + name);
      if (done) done(this.folders.find(f => f.raw === raw));
    });
  },
  renameFolder(f) {
    const cut = f.sep ? f.raw.lastIndexOf(f.sep) + 1 : 0;
    askText('Ordner umbenennen', 'Name', Imap.utf7(f.raw.slice(cut)), 'Umbenennen', async name => {
      const was = f.raw, raw = was.slice(0, cut) + this.checkName(name, f.sep), open = this.folder.raw;
      if (raw === was) return;
      if (this.folders.some(x => x !== f && x.raw.toLowerCase() === raw.toLowerCase())) throw new Error('Diesen Ordner gibt es schon.');
      await Imap.rename(was, raw);
      for (const x of this.folders) if (x === f || (f.sep && x.raw.startsWith(was + f.sep))) x.raw = raw + x.raw.slice(was.length);
      await this.refreshFolders();
      if (this.folder.raw !== open) await this.load();
    });
  },
  async refreshFolders() { await this.loadFolders(); if (!this.folder.virtual && !this.folders.includes(this.folder)) { this.folder = this.byRole('inbox') || this.folders[0]; await this.load(); } this.drawSide(); },
  async badge() { this.unread = await Native.call('badge'); this.drawSide(); this.drawInfo(); this.countCats().catch(e => console.warn(e.message)); },

  // ----- Kategorien und VIP: Ansichten auf den Eingang -----
  guess(h) {
    const from = Mime.addresses(h.from)[0] || { mail: '' }, subject = Mime.words(h.subject), bulk = 'list-unsubscribe' in h || 'list-id' in h || /bulk|list/i.test(h.precedence || '');
    const promo = WORDS.promo.test(subject) || WORDS.promoFrom.test(from.mail), robot = WORDS.robot.test(from.mail);
    return { mail: from.mail.toLowerCase(), cat: !bulk && !robot ? 'primary' : bulk && promo ? 'promo' : WORDS.buy.test(subject) ? 'buy' : 'updates' };
  },
  // Kopfzeilen nur einmal laden; Anfragen nacheinander, damit nichts doppelt geholt wird.
  know(uids) {
    return this.knowing = (this.knowing || Promise.resolve()).catch(() => {}).then(async () => {
      const miss = uids.filter(u => !this.known.has(u));
      if (miss.length) for (const o of await Imap.kinds(this.byRole('inbox').raw, miss)) this.known.set(o.uid, this.guess(o.headers));
    });
  },
  catOf(uid) { const k = this.known.get(uid); return k ? this.ownCats[k.mail] || (k.mail in this.vips ? 'primary' : k.cat) : ''; },
  inCat(uid, cat) { const k = this.known.get(uid); return !!k && (cat === 'vip' ? k.mail in this.vips : this.catOf(uid) === cat); },
  get vips() { return Pref.get('mail-vip', {}); }, get ownCats() { return Pref.get('mail-absender', {}); },
  async countCats() {
    const inbox = this.byRole('inbox'), side = this.side; if (!inbox) return;
    const uids = await Imap.search(inbox.raw, '', 'UNSEEN');
    for (let i = 0; i < uids.length; i += 200) { await this.know(uids.slice(i, i + 200)); if (side !== this.side) return; }
    const n = {}, vips = this.vips, own = this.ownCats;
    for (const u of uids) { const k = this.known.get(u); if (!k) continue; const vip = k.mail in vips, c = own[k.mail] || (vip ? 'primary' : k.cat); n[c] = (n[c] || 0) + 1; if (vip) n.vip = (n.vip || 0) + 1; }
    this.catUnread = n; this.drawSide(); if (this.cat) this.drawInfo();
  },
  async sendersChanged() { await this.countCats().catch(fail); this.drawRows(); if (this.cat) await this.load(true).catch(fail); },
  setVip(m, on) { const a = m.from[0], all = this.vips; if (on) all[a.mail.toLowerCase()] = a.name || a.mail; else delete all[a.mail.toLowerCase()]; Pref.set('mail-vip', all); toast(on ? 'Zu VIP hinzugefügt: ' + (a.name || a.mail) : 'Aus VIP entfernt: ' + (a.name || a.mail)); return this.sendersChanged(); },
  askCat(m) {
    const a = m.from[0], mail = a.mail.toLowerCase(), set = c => { const all = this.ownCats; if (c) all[mail] = c; else delete all[mail]; Pref.set('mail-absender', all); toast(c ? `${a.name || a.mail}: künftig unter „${CATS[c][1]}“` : 'Wird wieder automatisch sortiert'); return this.sendersChanged(); };
    openMenu(...openMenu.at, [...Object.entries(CATS).map(([c, [i, text]]) => ({ icon: this.ownCats[mail] === c ? 'select' : i, text, run: () => set(c) })), ...(this.ownCats[mail] ? [null, { icon: 'refresh', text: 'Automatisch sortieren', run: () => set('') }] : [])], 'Alle Mails von ' + (a.name || a.mail));
  },
  gearItems() {
    const on = Pref.get('mail-kategorien', true), clear = (r, icon, text) => this.byRole(r) && { icon, text, run: () => this.empty(this.byRole(r)) };
    return [{ icon: 'layers', text: on ? 'Kategorien ausblenden' : 'Kategorien einblenden', run: () => { Pref.set('mail-kategorien', !on); this.drawSide(); if (on && this.cat && this.cat !== 'vip') { this.cat = ''; this.drawSide(); return this.load(); } } }, null, clear('trash', 'bin', 'Papierkorb leeren …'), clear('junk', 'junk', 'Ordner „Spam“ leeren …')].filter(x => x !== undefined);
  },
  async empty(f) {
    const uids = await Imap.search(f.raw, ''), n = uids.length, name = this.label(f);
    if (!n) return toast(`„${name}“ ist schon leer.`);
    if (!await confirmDialog(`„${name}“ leeren?`, (n === 1 ? 'Die eine E-Mail darin wird' : `Alle ${num(n)} E-Mails darin werden`) + ' endgültig gelöscht und lassen sich nicht wiederherstellen.', n === 1 ? '1 E-Mail löschen' : num(n) + ' E-Mails löschen')) return;
    await Imap.erase(f.raw, uids); toast(`„${name}“ geleert`); await this.recount(f);
    if (this.folder === f) await this.load();
  },

  // ----- Liste -----
  async load(quiet) {
    const token = ++this.token, folder = this.folder, cat = this.cat;
    this.sorting = false;
    this.filterButton.classList.toggle('active', !!this.filter); this.filterButton.setAttribute('aria-pressed', String(!!this.filter));
    if (!quiet) { this.notice = ''; this.anchor = null; this.picking = false; this.clearDetail(); this.info.textContent = ''; this.listBox.replaceChildren(spinner()); }
    this.drawTitle(); this.drawCats();
    const size = Math.max(40, quiet ? Math.min(this.rows.length, 200) : 0);
    const all = await Imap.search(folder.raw, this.query, this.filter); let uids = all, rest = [];
    if (cat) {
      let n = 0; uids = [];
      while (n < all.length && uids.length < size) { const part = all.slice(n, n += 400); await this.know(part); if (token !== this.token) return; uids.push(...part.filter(u => this.inCat(u, cat))); }
      rest = all.slice(n);
    }
    const rows = await Imap.list(folder.raw, uids.slice(0, size));
    // Nichts unter dem Finger austauschen: warten, bis Wischen, Ziehen oder Menue beendet sind.
    while (quiet && token === this.token && (this.swipe || this.drag || this.pull.held || this.listBox.querySelector('.press') || document.querySelector('.menu'))) await new Promise(r => setTimeout(r, 200));
    if (token !== this.token) return;
    const same = quiet && this.listBox.querySelector('.mail') && JSON.stringify(rows) === JSON.stringify(this.rows);
    this.uids = uids; this.rows = rows; this.loading = false; this.next = Math.min(size, uids.length); this.sorting = rest.length > 0;
    for (const u of [...this.sel]) if (!rows.some(r => r.uid === u)) this.sel.delete(u);
    if (!same) this.drawRows(); this.drawInfo(); this.drawBulk(); this.keep();
    if (rest.length) this.sortRest(rest, cat, token).catch(e => { if (token === this.token) { this.sorting = false; this.drawInfo(); fail(e); } });
    if (folder.virtual) { if (!this.query && !this.filter) { folder.count = uids.length; this.drawSide(); } }
    else if (folder.role !== 'inbox') { const n = (await Imap.search(folder.raw, '', 'UNSEEN')).length; if (token !== this.token) return; folder.unread = n; this.drawInfo(); }
    this.badge().catch(e => console.warn(e.message));
  },
  // Liste heruntergezogen: beim Server nachfragen, waehrend die alte Liste stehen bleibt.
  async refresh() {
    const folder = this.folder, side = this.side, say = text => { this.notice = text; this.drawInfo(); };
    say('Suche nach neuen E-Mails …');
    try {
      if (!folder.virtual) await Imap.run(folder.raw, 'NOOP'); // erst danach kennt eine laenger offene Verbindung neue Mails
      if (folder !== this.folder || side !== this.side) return;
      await this.load(true);
    } catch (e) { if (folder === this.folder && side === this.side) say(''); throw e; }
    if (folder !== this.folder || side !== this.side) return;
    say('Gerade aktualisiert'); clearTimeout(this.noticeTimer); this.noticeTimer = setTimeout(() => { if (this.notice === 'Gerade aktualisiert') say(''); }, 2500);
    this.countAll().then(() => { this.counted = Date.now(); this.keep(); }).catch(e => console.warn(e.message));
  },
  // Aeltere Mails im Hintergrund einsortieren, waehrend die Liste schon benutzbar ist.
  async sortRest(rest, cat, token) {
    for (let i = 0; i < rest.length; i += 400) {
      const part = rest.slice(i, i + 400); await this.know(part); if (token !== this.token) return;
      this.uids.push(...part.filter(u => this.inCat(u, cat))); this.sorting = i + 400 < rest.length; this.drawInfo();
      if (this.listBox.scrollHeight <= this.listBox.clientHeight + 400) await this.more();
    }
    if (token === this.token && !this.rows.length) this.drawRows();
  },
  drawInfo() {
    const n = this.uids.length, unread = this.cat ? this.catUnread[this.cat] : this.folder.virtual ? 0 : this.folder.role === 'inbox' ? this.unread : this.folder.unread;
    if (this.filter) return this.info.replaceChildren('Gefiltert nach: ', h('button', { type: 'button', class: 'link', onclick: () => this.askFilter() }, this.filterNames()));
    if (this.notice && !this.query) return void (this.info.textContent = this.notice);
    this.info.textContent = this.query ? num(n) + ' Treffer' : `${num(n)} ${n === 1 ? 'Nachricht' : 'Nachrichten'}` + (unread ? `, ${num(unread)} ungelesen` : '') + (this.sorting ? ' – sortiere …' : '');
  },
  async more() {
    if (this.loading || !this.next || this.next >= this.uids.length) return;
    this.loading = true;
    const token = this.token;
    try {
      const part = this.uids.slice(this.next, this.next + 40), rows = await Imap.list(this.folder.raw, part);
      if (token !== this.token) return;
      // Waehrend des Ladens kann etwas entfernt worden sein: nur anhaengen, was noch zur Liste gehoert.
      const fresh = rows.filter(r => this.uids.includes(r.uid) && !this.rows.some(x => x.uid === r.uid));
      const last = part.map(u => this.uids.indexOf(u)).reduce((a, b) => Math.max(a, b), -1);
      if (last >= 0) this.next = last + 1;
      if (!this.rows.length) this.listBox.replaceChildren();
      this.rows.push(...fresh);
      this.listBox.append(...fresh.map(r => this.row(r)));
    } catch (e) { fail(e); } finally { if (token === this.token) this.loading = false; }
  },
  when(d) {
    const n = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()), diff = Math.round((day(n) - day(d)) / 864e5);
    return diff === 0 ? d.toLocaleTimeString('de', { hour: 'numeric', minute: '2-digit' }) : diff === 1 ? 'Gestern' : d.toLocaleDateString('de');
  },
  face(a) {
    const name = a.name || a.mail || '?', e = avatar(name);
    let n = 0; for (const c of (a.mail || name).toLowerCase()) n = (n * 31 + c.charCodeAt(0)) >>> 0;
    e.classList.add('face'); e.style.background = FACES[n % FACES.length];
    return e;
  },
  row(m) {
    const who = this.folder.role === 'sent' || this.folder.role === 'drafts' ? m.to : m.from, on = this.sel.has(m.uid);
    const el = h('div', { class: 'mail' + (m.seen ? '' : ' unread') + (on ? ' on' : ''), role: 'option', 'aria-selected': String(on), tabindex: this.anchor === m.uid || (this.anchor === null && this.rows[0] === m) ? '0' : '-1', 'data-uid': m.uid, draggable: !touch(),
      onclick: guard(e => this.click(m, e)), 
      ondragstart: e => {
        this.drag = this.sel.has(m.uid) ? this.selected() : [m];
        e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', m.subject);
        const ghost = h('div', { class: 'ghost' }, this.drag.length === 1 ? m.subject || 'Kein Betreff' : this.drag.length + ' Nachrichten');
        document.body.append(ghost); e.dataTransfer.setDragImage(ghost, -12, -8); setTimeout(() => ghost.remove());
      }, ondragend: () => { this.drag = null; } },
      h('span', { class: 'dot', role: m.seen ? null : 'img', 'aria-label': m.seen ? null : 'Ungelesen' }), h('span', { class: 'tick' }, icon('select')), this.face(who[0] || {}),
      h('div', { class: 'text' }, h('div', { class: 'top' }, h('span', { class: 'who' }, who.map(a => a.name || a.mail).join(', ') || 'Unbekannt'), h('time', {}, this.when(m.date)),
        h('button', { type: 'button', class: 'dots3', tabindex: '-1', 'aria-label': 'Aktionen', title: 'Aktionen', onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); this.context(m, r.left, r.bottom + 4); } }, icon('more'))),
        h('div', { class: 'top' }, h('span', { class: 'subject' }, m.subject || 'Kein Betreff'), h('span', { class: 'marks' }, who[0] && who === m.from && who[0].mail.toLowerCase() in this.vips && h('span', { class: 'vip', role: 'img', 'aria-label': 'VIP' }, icon('star')), m.answered && icon('reply'), m.attach && icon('clip'), m.flagged && h('span', { class: 'flagged', role: 'img', 'aria-label': 'Markiert' }, icon('flag')))), h('span', { class: 'preview' }, m.preview)));
    this.gestures(el, m);
    return el;
  },
  // ----- Gesten auf Handy und Tablet, nach dem Vorbild von Apples Mail-App -----
  gestures(el, m) {
    let t = null, timer, lift, ended = -1e9;
    const still = () => { clearTimeout(timer); clearTimeout(lift); el.classList.remove('press', 'lift'); };
    const hold = () => { if (!t || t.mode) return; still(); t.mode = 'held'; this.peek(m, t.x, t.y); };
    const end = (e, cancelled) => {
      still(); if (!t) return;
      const mode = t.mode, s = this.swipe; t = null;
      if (mode && mode !== 'scroll') { ended = performance.now(); if (e.cancelable) e.preventDefault(); }
      if (mode !== 'swipe' || !s) return;
      if (cancelled) s.close(); else if (s.release(e.timeStamp)) guard(s.actions[0].run)();
    };
    el.addEventListener('touchstart', e => {
      still();
      if (e.touches.length > 1) { if (t && t.mode === 'swipe') this.closeSwipe(); t = null; return; }
      const { clientX: x, clientY: y } = e.touches[0]; let s = this.swipe;
      if (s && s.el !== el && s.closing) { s.destroy(); s = null; }
      t = { x, y, base: s && s.el === el && !s.busy ? s.grab() : 0, mode: '' };
      if (s && (s.busy || s.el !== el)) { if (!s.busy) s.close(); t.mode = 'dead'; } else if (!s) { lift = setTimeout(() => el.classList.add('press'), 70); timer = setTimeout(hold, 500); }
    }, { passive: true });
    el.addEventListener('touchmove', e => {
      if (!t) return;
      const dx = e.touches[0].clientX - t.x, dy = e.touches[0].clientY - t.y;
      if (!t.mode) {
        if (Math.hypot(dx, dy) < 7) return;
        still(); t.mode = Math.abs(dx) > Math.abs(dy) && !this.picking ? 'swipe' : 'scroll';
        t.slop = Math.sign(dx) * 7; // ohne Sprung beim Loslaufen
        if (t.mode === 'scroll') this.closeSwipe();
      }
      if (t.mode === 'swipe') this.drawSwipe(el, m, t.base + dx - t.slop, e.timeStamp);
    }, { passive: true });
    el.addEventListener('touchend', e => { if (t && !t.mode && this.swipe) { t.mode = 'dead'; this.closeSwipe(); } end(e); });
    el.addEventListener('touchcancel', e => end(e, true));
    el.addEventListener('contextmenu', e => { e.preventDefault(); if (t) hold(); else if (performance.now() - ended > 700) this.context(m, e.clientX, e.clientY); });
  },
  drawSwipe(el, m, x, time) {
    const sign = x < 0 ? -1 : 1; let s = this.swipe;
    if (!s || s.el !== el || s.sign !== sign) {
      if (s) s.destroy();
      const folder = this.folder, close = () => this.swipe ? this.swipe.close() : null;
      const mark = (flag, key) => async () => { await close(); await this.mark([m], folder, flag, key, !m[key]); };
      const kill = async () => {
        if (folder.role === 'trash') { close(); return this.trash([m], folder); } // fragt erst nach
        const mine = this.swipe; await mine.leave(); mine.destroy(); if (el.isConnected) collapseRow(el);
        try { await this.trash([m], folder); } catch (e) { if (folder === this.folder) this.drawRows(); throw e; }
      };
      s = this.swipe = new Swipe(this.listBox, el, sign, sign > 0 ? [{ kind: 'seen', icon: m.seen ? 'unread' : 'read', text: m.seen ? 'Ungelesen' : 'Gelesen', label: m.seen ? 'Als ungelesen markieren' : 'Als gelesen markieren', run: mark('\\Seen', 'seen') }] : [
        { kind: 'kill', icon: 'trash', text: 'Löschen', label: folder.role === 'trash' ? 'Endgültig löschen' : 'In Papierkorb bewegen', run: kill },
        { kind: 'flag', icon: 'flag', text: m.flagged ? 'Aufheben' : 'Markieren', label: m.flagged ? 'Markierung entfernen' : 'Markieren', run: mark('\\Flagged', 'flagged') },
        { kind: 'more', icon: 'more', text: 'Mehr', label: 'Mehr', run: () => { const r = this.listBox.getBoundingClientRect(); close(); this.context(m, r.right, el.getBoundingClientRect().top + 20); } }], x => { if (this.swipe === x) this.swipe = null; });
      s.dragging = true;
    }
    s.move(x, time);
  },
  closeSwipe(now) { const s = this.swipe; if (s && now) s.destroy(); else if (s && !s.busy) s.close(); },
  // Langes Druecken: Vorschau der Mail, darunter das Menue. Die Mail gilt dadurch nicht als gelesen.
  peek(m, x, y) {
    if (document.querySelector('.menu')) return;
    getSelection().removeAllRanges();
    if (this.picking || (this.sel.size > 1 && this.sel.has(m.uid))) return this.context(m, x, y);
    const folder = this.folder, items = this.items([m], folder, true), a = m.from[0] || {}, text = h('div', { class: 'peektext' }, m.preview);
    const card = h('div', { class: 'peekcard' }, h('div', { class: 'sender' }, this.face(a), h('div', {}, h('strong', {}, a.name || a.mail || 'Unbekannt'), h('div', {}, 'An: ' + (m.to.map(t => t.name || t.mail).join(', ') || '–'))), h('time', {}, this.when(m.date))), h('h2', { class: 'subjectline' }, m.subject || 'Kein Betreff'), text);
    const flat = innerHeight < 520 && innerWidth > innerHeight; // Handy quer: Menue daneben statt darunter
    const back = h('div', { class: 'peek' + (flat ? ' beside' : ''), onclick: e => { const open = card.contains(e.target); closeMenu(); if (open) guard(() => this.click(m, e))(); } }, card);
    document.body.append(back);
    openMenu(flat ? innerWidth : card.offsetLeft, flat ? 12 : innerHeight, [items.slice(0, 3), ...items.slice(3)], '', back);
    const menu = document.querySelector('.menu'), close = menu.close, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
    card.style.height = (flat ? innerHeight - 24 : menu.offsetTop - card.offsetTop - 10) + 'px';
    // Karte und Menue federn aus der gedrueckten Zeile heraus und beim Schliessen dorthin zurueck.
    const spot = card.getBoundingClientRect(), from = [{ transform: 'scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], how = { duration: 380, easing: 'linear(0,.13,.36,.57,.73,.84,.91,.95,.975,.99,1)' };
    card.style.transformOrigin = `${x - spot.left}px ${y - spot.top}px`; menu.style.transformOrigin = '20% 0';
    if (!calm) { back.animate([{ backgroundColor: '#0000' }, {}], { duration: 220 }); card.animate(from, how); menu.animate([{ transform: 'translateY(-24px) scale(.8)', opacity: 0 }, from[1]], how); }
    menu.close = () => {
      close(); if (back.classList.contains('out')) return;
      const ghost = menu.cloneNode(true); ghost.close = () => ghost.remove(); ghost.inert = true; ghost.classList.add('ghostmenu');
      back.classList.add('out'); back.append(ghost); const over = () => back.remove();
      if (calm) return over();
      card.animate(from.slice().reverse(), { duration: 170, easing: 'ease-in', fill: 'forwards' }); back.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).onfinish = over; setTimeout(over, 400);
    };
    Imap.message(folder.raw, m.uid).then(msg => {
      if (!back.isConnected) return;
      const frame = h('iframe', { class: 'body', title: 'Vorschau', tabindex: '-1' });
      frame.setAttribute('sandbox', ''); frame.srcdoc = this.clean(msg.html !== null ? msg.html : textToHtml(msg.text || ''), msg.files, this.images(folder));
      text.replaceWith(frame);
    }).catch(e => console.warn(e.message)); // der Textanfang bleibt stehen
  },
  drawRows() {
    this.closeSwipe(true);
    const focus = this.listBox.contains(document.activeElement), top = this.listBox.scrollTop;
    this.listBox.replaceChildren(...(this.rows.length ? this.rows.map(r => this.row(r)) : [this.sorting ? spinner() : empty(this.query || this.filter ? 'Keine Treffer' : 'Keine E-Mails')]));
    this.listBox.scrollTop = top;
    if (focus) this.focusRow(this.anchor);
  },
  rowEl(uid) { return this.listBox.querySelector(`[data-uid="${uid}"]`); },
  focusRow(uid) { const e = this.rowEl(uid); if (e) { e.tabIndex = 0; e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'nearest' }); } },
  redraw(m) { const old = this.rowEl(m.uid), r = this.rows.find(x => x.uid === m.uid); if (old && r) { if (this.swipe && this.swipe.el === old) this.swipe.destroy(); const focus = old === document.activeElement; const e = this.row(r); old.replaceWith(e); if (focus) e.focus({ preventScroll: true }); } },

  // ----- Auswahl -----
  selected() { return this.rows.filter(r => this.sel.has(r.uid)); },
  drawSel() { for (const e of this.listBox.querySelectorAll('.mail')) { const on = this.sel.has(+e.dataset.uid); e.classList.toggle('on', on); e.setAttribute('aria-selected', String(on)); e.tabIndex = +e.dataset.uid === this.anchor ? 0 : -1; } this.drawBulk(); },
  range(to) { const i = this.rows.findIndex(r => r.uid === this.anchor), j = this.rows.findIndex(r => r.uid === to); return i < 0 ? [to] : this.rows.slice(Math.min(i, j), Math.max(i, j) + 1).map(r => r.uid); },
  async click(m, e) {
    this.edge = e.shiftKey ? m.uid : null;
    if (e.shiftKey) { this.sel = new Set([...(e.ctrlKey || e.metaKey ? this.sel : []), ...this.range(m.uid)]); return this.selectionChanged(); }
    if (e.ctrlKey || e.metaKey || this.picking) { if (!this.sel.delete(m.uid)) this.sel.add(m.uid); this.anchor = m.uid; return this.selectionChanged(); }
    this.sel = new Set([m.uid]); this.anchor = m.uid; this.focusRow(m.uid);
    return this.openMail(m);
  },
  // Eine ausgewaehlte Mail bleibt geoeffnet; geoeffnet (und damit gelesen) wird nur durch einen einfachen Klick.
  selectionChanged() {
    this.drawSel();
    if (this.sel.size === 1 && this.current && this.sel.has(this.current.uid)) return;
    this.current = null; this.drawMany();
  },
  drawMany() {
    const ms = this.selected(), n = ms.length;
    if (!n) return this.detail.replaceChildren(this.toolbar([]), empty('Keine E-Mail ausgewählt'));
    this.detail.replaceChildren(this.toolbar(n === 1 ? ms : []), h('div', { class: 'empty many' }, h('div', {}, icon('stack'), h('p', {}, n === 1 ? '1 E-Mail ausgewählt' : num(n) + ' E-Mails ausgewählt'), h('div', { class: 'choices' }, this.bulkButtons()))));
  },
  bulkButtons() {
    const button = (text, run) => h('button', { type: 'button', class: 'link', disabled: !this.sel.size, onclick: guard(e => run(this.selected(), e)) }, text);
    return [button('Markieren', (ms, e) => menuBelow(e.target, this.markItems(ms, this.folder))), button('Bewegen', ms => this.askMove(ms, this.folder)), button(this.folder.role === 'trash' ? 'Löschen' : 'In Papierkorb bewegen', ms => this.trash(ms, this.folder))];
  },
  drawBulk() {
    const ms = () => this.selected(), folder = this.folder, b = (i, text, run, extra) => iconButton(i, text, guard(run), { disabled: !this.sel.size, class: 'ib ' + (extra || '') });
    const spam = () => folder.role !== 'junk' && this.byRole('junk') ? [{ icon: 'junk', text: 'In „Spam“ bewegen', danger: true, run: () => this.moveTo(ms(), folder, this.byRole('junk')) }] : [];
    // Nach dem Markieren endet die Auswahl, wie auf dem iPhone.
    const marks = () => this.markItems(ms(), folder).reverse().map(x => ({ ...x, run: async () => { await x.run(); this.pick(false); } }));
    this.bulk.replaceChildren(...(this.picking ? [b('flag', 'Markieren', e => menuBelow(e.currentTarget || e.target, [...spam(), ...marks()], this.sel.size === 1 ? '1 E-Mail' : num(this.sel.size) + ' E-Mails')), b('folder', 'Bewegen', () => this.askMove(ms(), folder)), b('trash', folder && folder.role === 'trash' ? 'Endgültig löschen' : 'In Papierkorb bewegen', () => this.trash(ms(), folder))] : []));
    this.bulk.hidden = this.allButton.hidden = !this.picking; this.filterButton.hidden = this.picking; this.cats.inert = this.picking; this.listBox.classList.toggle('picking', this.picking);
    this.pickButton.textContent = this.picking ? 'Fertig' : 'Auswählen'; this.allButton.textContent = this.sel.size && this.sel.size === this.rows.length ? 'Keine' : 'Alle auswählen';
    if (folder) this.drawTitle();
  },
  pick(on, m) { this.picking = on; this.sel = new Set(on && m ? [m.uid] : []); this.anchor = m ? m.uid : null; this.selectionChanged(); },
  clearDetail() { this.sel.clear(); this.current = null; this.drawMany(); this.drawBulk(); },
  keys(e) {
    if (e.target.closest('.dots3')) return;
    const from = e.shiftKey && this.edge ? this.edge : this.anchor, at = this.rows.findIndex(r => r.uid === from), ms = this.selected();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const m = this.rows[at + (e.key === 'ArrowDown' ? 1 : -1)]; e.preventDefault();
      if (!m) return;
      if (e.shiftKey) { this.edge = m.uid; this.sel = new Set(this.range(m.uid)); this.selectionChanged(); this.rowEl(m.uid).scrollIntoView({ block: 'nearest' }); return; }
      this.edge = null; this.anchor = m.uid; this.sel = new Set([m.uid]); this.drawSel(); this.focusRow(m.uid);
      clearTimeout(this.keyTimer); this.keyTimer = setTimeout(guard(() => { if (this.anchor === m.uid && this.sel.size === 1 && this.rows.includes(m)) return this.openMail(m); }), 250);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); this.sel = new Set(this.rows.map(r => r.uid)); this.selectionChanged(); }
    else if (e.key === 'Escape' && this.sel.size) { this.pick(false); }
    else if (e.key === 'Delete' && ms.length) { e.preventDefault(); guard(() => this.trash(ms, this.folder))(); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.uid) { e.preventDefault(); const m = this.rows.find(r => r.uid === +e.target.dataset.uid); if (m) guard(() => this.click(m, e))(); }
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { const m = this.rows.find(r => r.uid === +e.target.dataset.uid), r = e.target.getBoundingClientRect(); if (m) { e.preventDefault(); this.context(m, r.left + 60, r.top + 40); } }
  },

  // ----- Menues -----
  context(m, x, y) {
    if (!this.sel.has(m.uid) && !this.picking) { const r = this.rowEl(m.uid); this.listBox.querySelectorAll('.aim').forEach(e => e.classList.remove('aim')); r.classList.add('aim'); }
    const ms = this.sel.has(m.uid) ? this.selected() : [m];
    openMenu(x, y, this.items(ms, this.folder, true), ms.length > 1 ? num(ms.length) + ' Nachrichten ausgewählt' : '');
    const menu = document.querySelector('.menu'), close = menu.close;
    menu.close = () => { close(); this.listBox.querySelectorAll('.aim').forEach(e => e.classList.remove('aim')); };
  },
  markItems(ms, folder) {
    const n = ms.length > 1 ? num(ms.length) + ' Nachrichten ' : '', flagged = ms.every(m => m.flagged), seen = ms.every(m => m.seen);
    return [{ icon: 'flag', text: flagged ? 'Markierung entfernen' : n ? n + 'markieren' : 'Markieren', run: () => this.mark(ms, folder, '\\Flagged', 'flagged', !flagged) },
      { icon: seen ? 'unread' : 'read', text: (n || 'Nachricht ') + (seen ? 'als ungelesen markieren' : 'als gelesen markieren'), run: () => this.mark(ms, folder, '\\Seen', 'seen', !seen) }];
  },
  items(ms, folder, list) {
    const one = ms.length === 1, n = one ? 'Nachricht ' : num(ms.length) + ' Nachrichten ', to = r => this.byRole(r) && folder.role !== r, move = r => () => this.moveTo(ms, folder, this.byRole(r));
    return [...(one ? [['reply', 'Antworten', 'reply'], ['replyAll', 'Allen antworten', 'all'], ['forward', 'Weiterleiten', 'forward']].map(([i, text, kind]) => ({ icon: i, text, run: () => this.reply(ms[0], folder, kind) })) : []), null,
      ...this.markItems(ms, folder), null, { icon: 'folder', text: n + 'bewegen …', run: () => this.askMove(ms, folder) },
      to('archive') && { icon: 'archive', text: n + 'archivieren', run: move('archive') },
      folder.role === 'junk' ? { icon: 'inbox', text: 'Kein Spam: in „Eingang“ bewegen', run: move('inbox') } : to('junk') && { icon: 'junk', text: n + 'in „Spam“ bewegen', run: move('junk') },
      ...this.senderItems(ms, folder), ...(list && !this.picking ? [null, { icon: 'select', text: 'Mehrere auswählen', run: () => this.pick(true, ms[0]) }] : []).filter(() => one && touch()), null,
      { icon: 'trash', text: folder.role === 'trash' ? n + 'endgültig löschen …' : n + 'in Papierkorb bewegen', danger: true, run: () => this.trash(ms, folder) }].filter(x => x !== false && x !== undefined);
  },
  senderItems(ms, folder) {
    const a = ms[0].from[0];
    if (ms.length > 1 || !a || folder.role === 'sent' || folder.role === 'drafts') return [];
    const vip = a.mail.toLowerCase() in this.vips;
    return [null, { icon: 'star', text: vip ? 'Absender aus VIP entfernen' : 'Absender zu VIP hinzufügen', run: () => this.setVip(ms[0], !vip) }, Pref.get('mail-kategorien', true) && { icon: 'layers', text: 'Absender kategorisieren …', run: () => this.askCat(ms[0]) }];
  },
  toolbar(ms) {
    const folder = this.folder, off = !ms.length, b = (i, text, run) => iconButton(i, text, guard(run), { disabled: off });
    return h('header', { class: 'tools' }, iconButton('back', 'Zurück', () => pane(1), { class: 'ib phone' }), h('i', { class: 'gap' }),
      b('reply', 'Antworten', () => this.reply(ms[0], folder, 'reply')), b('replyAll', 'Allen antworten', () => this.reply(ms[0], folder, 'all')), b('forward', 'Weiterleiten', () => this.reply(ms[0], folder, 'forward')),
      b('folder', 'Bewegen', () => this.askMove(ms, folder)), b('trash', folder && folder.role === 'trash' ? 'Endgültig löschen' : 'In Papierkorb bewegen', () => this.trash(ms, folder)), b('more', 'Mehr', e => menuBelow(e.currentTarget || e.target, this.items(ms, folder))),
      h('i', { class: 'gap' }), iconButton('compose', 'Neue E-Mail', () => this.compose({})));
  },
  askMove(ms, folder) {
    if (!ms.length) return;
    let target = null, close;
    const find = h('input', { type: 'search', class: 'field', placeholder: 'Ordner suchen', 'aria-label': 'Ordner suchen', oninput: () => draw() }), box = h('div', { class: 'picker', role: 'listbox', 'aria-label': 'Postfach' });
    const go = async () => { if (!target) throw new Error('Bitte wähle ein Postfach aus.'); await this.moveTo(ms, folder, target); };
    const draw = () => {
      const q = find.value.trim().toLowerCase(), hit = this.folders.filter(f => this.label(f).toLowerCase().includes(q));
      if (target && !hit.includes(target)) target = null;
      if (q && hit.filter(f => f !== folder).length === 1) target = hit.find(f => f !== folder);
      const item = f => h('button', { type: 'button', role: 'option', class: 'nav' + (f === target ? ' on' : ''), 'aria-selected': String(f === target), disabled: f === folder, onclick: () => { target = f; draw(); }, ondblclick: guard(async () => { target = f; close(); await go(); }) }, icon(f.role || 'folder'), h('span', {}, this.label(f)));
      const top = box.scrollTop, own = hit.filter(f => !f.role);
      box.replaceChildren(...hit.filter(f => f.role).map(item), ...(own.length ? [h('div', { class: 'section' }, h('h2', {}, 'Ordner'))] : []), ...own.map(item), ...(hit.length ? [] : [empty('Kein Ordner gefunden')]));
      box.scrollTop = top;
      const ok = box.closest('dialog'); if (ok) ok.querySelector('.primary').disabled = !target;
    };
    draw();
    close = dialog(ms.length === 1 ? 'E-Mail bewegen' : num(ms.length) + ' E-Mails bewegen', h('div', {}, find, box), [{ text: 'Neuer Ordner …', run: () => { this.newFolder(f => { find.value = ''; target = f || null; draw(); const on = box.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' }); }); return false; } }, { text: 'Abbrechen' }, { text: 'Bewegen', kind: 'primary', run: go }]);
    find.addEventListener('keydown', e => { if (e.key === 'Enter' && target) { e.preventDefault(); box.closest('dialog').querySelector('.primary').click(); } });
    draw(); find.focus();
  },

  // ----- Aktionen: immer eine Liste von Nachrichten aus einem Ordner -----
  // Im Spam-Ordner bleiben Bilder immer blockiert: Sie wuerden dem Absender bestaetigen, dass es die Adresse gibt.
  images: folder => folder.role !== 'junk' && Pref.get('mail-bilder', true),
  async openMail(m) {
    const folder = this.folder;
    if (folder.role === 'drafts') return this.openDraft(m, folder);
    this.current = { ...m, folder }; this.sel = new Set([m.uid]); this.drawSel();
    this.detail.replaceChildren(this.toolbar([]), spinner()); pane(2);
    let msg;
    try { msg = await Imap.message(folder.raw, m.uid); } catch (e) { if (this.current && this.current.uid === m.uid) this.detail.replaceChildren(this.toolbar([]), empty(e.message)); throw e; }
    if (!this.current || this.current.uid !== m.uid || this.current.folder !== folder) return;
    this.current.msg = msg;
    this.render(m, msg, this.images(folder));
    if (!m.seen) await this.mark([m], folder, '\\Seen', 'seen', true);
  },
  async reply(m, folder, kind) {
    const c = this.current, msg = c && c.uid === m.uid && c.folder === folder && c.msg || await Imap.message(folder.raw, m.uid);
    this.answer(m, msg, folder, kind);
  },
  async mark(ms, folder, flag, key, on) {
    const uids = ms.map(m => m.uid);
    await Imap.flag(folder.raw, uids, flag, on);
    for (const m of ms) m[key] = on;
    // Die Liste kann inzwischen neu geladen sein: Zeilen ueber die Nummer suchen.
    if (folder === this.folder) for (const r of this.rows) if (uids.includes(r.uid)) { r[key] = on; this.redraw(r); }
    if (key === 'flagged') this.flagsChanged();
    if (key === 'seen' && folder.virtual) { await this.badge(); this.countAll().catch(e => console.warn(e.message)); }
    else if (key === 'seen') { if (folder.role === 'inbox') await this.badge(); else { await this.recount(folder); this.drawInfo(); } }
  },
  gone(uids, folder) {
    if (folder !== this.folder) return;
    const had = new Set(uids), i = this.rows.findIndex(r => had.has(r.uid)), focus = this.listBox.contains(document.activeElement) || document.activeElement === document.body;
    this.next -= this.uids.slice(0, this.next).filter(u => had.has(u)).length;
    this.uids = this.uids.filter(u => !had.has(u)); this.rows = this.rows.filter(r => !had.has(r.uid));
    for (const u of uids) { this.sel.delete(u); const e = this.rowEl(u); if (e) e.remove(); }
    const lost = had.has(this.anchor);
    if (lost) { const n = this.rows[Math.min(Math.max(i, 0), this.rows.length - 1)]; this.anchor = n ? n.uid : null; }
    if (!this.current || had.has(this.current.uid)) { this.current = null; this.drawMany(); pane(1); }
    if (this.picking) this.picking = false;
    this.drawSel(); if (focus && lost && this.anchor !== null) this.focusRow(this.anchor);
    if (!this.rows.length) { if (this.uids.length) this.load(true).catch(fail); else this.drawRows(); } else if (this.listBox.scrollHeight <= this.listBox.clientHeight + 400) this.more();
    this.drawInfo();
  },
  async moveTo(ms, folder, target) {
    if (!target || !ms.length || target === folder) return;
    const uids = ms.map(m => m.uid);
    try { await Imap.move(folder.raw, uids, target.raw); } catch (e) { if (folder === this.folder) this.load(true).catch(x => console.warn(x.message)); throw e; }
    if (folder.virtual) { this.clearDetail(); pane(1); this.load(true).catch(fail); } else this.gone(uids, folder);
    this.flagsChanged(); toast((ms.length === 1 ? 'Bewegt nach „' : num(ms.length) + ' Nachrichten bewegt nach „') + this.label(target) + '“');
    await this.recount(folder, target); await this.badge();
  },
  async trash(ms, folder) {
    const bin = this.byRole('trash'), n = ms.length;
    if (!n) return;
    if (bin && folder !== bin) return this.moveTo(ms, folder, bin);
    if (!await confirmDialog('Endgültig löschen?', (n === 1 ? 'Diese E-Mail kann' : num(n) + ' E-Mails können') + ' danach nicht wiederhergestellt werden.', 'Löschen')) return;
    await Imap.erase(folder.raw, ms.map(m => m.uid)); this.gone(ms.map(m => m.uid), folder); await this.recount(folder);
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
    // Links und Hoehe gelten, sobald der Text da ist; „load“ kaeme erst nach dem letzten (womoeglich langsamen) Bild.
    let wired = null;
    const wire = () => {
      const d = frame.contentDocument;
      if (!d || d === wired || d.URL !== 'about:srcdoc' || d.readyState === 'loading') return;
      wired = d;
      d.addEventListener('click', e => {
        const a = e.target.closest && e.target.closest('a[href],area[href]');
        if (!a) return;
        e.preventDefault();
        const url = a.getAttribute('href').trim();
        if (/^mailto:/i.test(url)) { const u = new URL(url); this.compose({ to: decodeURIComponent(u.pathname), subject: u.searchParams.get('subject') || '' }); }
        else if (/^https?:/i.test(url)) Native.call('open', { url }).catch(fail);
      });
      d.addEventListener('load', fit, true); d.addEventListener('error', fit, true);
      fit();
    };
    frame.addEventListener('load', () => { wire(); fit(); });
    const watch = n => { wire(); if (!wired && n) setTimeout(watch, 30, n - 1); };
    setTimeout(watch, 0, 300);
    frame.srcdoc = this.clean(html, msg.files, remote);
    const sender = from[0] || {}, more = h('div', { class: 'details', hidden: true }, h('div', {}, 'Von: ' + names(from)), h('div', {}, 'An: ' + (names(to) || '–')), cc.length ? h('div', {}, 'Kopie: ' + names(cc)) : null, h('div', {}, m.date.toLocaleString('de', { dateStyle: 'full', timeStyle: 'short' })));
    const short = l => l.map(a => a.name || a.mail).join(', ');
    this.detail.replaceChildren(this.toolbar([m]),
      h('div', { class: 'scroll' }, h('div', { class: 'sender' }, this.face(sender), h('div', {}, h('strong', {}, sender.name || sender.mail || 'Unbekannt'), sender.name ? h('span', { class: 'addr' }, sender.mail) : null, h('div', {}, 'An: ' + (short([...to, ...cc]) || '–'))),
          h('div', { class: 'right' }, h('time', {}, this.when(m.date)), h('button', { type: 'button', class: 'link', onclick: e => { more.hidden = !more.hidden; e.currentTarget.textContent = more.hidden ? 'Details' : 'Ausblenden'; } }, 'Details'))),
        more, h('h2', { class: 'subjectline' }, m.subject || 'Kein Betreff'),
        hasRemote && !remote ? h('div', { class: 'notice' }, 'Bilder aus dem Internet sind blockiert, damit der Absender nicht sieht, dass du die Mail geöffnet hast.', h('button', { type: 'button', class: 'link', onclick: () => this.render(m, msg, true) }, 'Bilder laden')) : null,
        files.length ? h('div', { class: 'files' }, files.map(f => h('button', { type: 'button', onclick: guard(async () => { if (await Native.call('save', { name: f.name, type: f.type, data: btoa(f.bin) })) toast('Gespeichert: ' + f.name); }) }, icon('clip'), h('span', {}, f.name), h('small', {}, f.bin.length < 1048576 ? Math.ceil(f.bin.length / 1024) + ' KB' : (f.bin.length / 1048576).toFixed(1).replace('.', ',') + ' MB')))) : null,
        frame));
  },
  sanitize(html, files, remote) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,iframe,frame,frameset,object,embed,applet,meta,link,base,form input,form button,form select,form textarea').forEach(e => e.remove());
    for (const e of doc.querySelectorAll('*')) for (const a of [...e.attributes]) if (/^on/i.test(a.name) || (/^(href|src|action|xlink:href)$/i.test(a.name) && /^\s*(javascript|vbscript|file):/i.test(a.value))) e.removeAttribute(a.name);
    for (const i of doc.querySelectorAll('img')) {
      const src = (i.getAttribute('src') || '').trim(), f = /^cid:/i.test(src) && files.find(x => x.cid && x.cid === decodeURIComponent(src.slice(4)));
      if (f && /^image\/(?!svg)/.test(f.type)) i.src = `data:${f.type};base64,${btoa(f.bin)}`;
      else if (!remote && !/^data:/i.test(src)) { i.removeAttribute('src'); i.removeAttribute('srcset'); }
    }
    return doc;
  },
  clean(html, files, remote) {
    const doc = this.sanitize(html, files, remote);
    const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:${remote ? ' https: http:' : ''}; font-src 'none'; form-action 'none'`;
    return `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width"><style>:root{color-scheme:light}html{background:#fff;overflow-y:hidden}body{margin:16px;font:15px/1.5 "Segoe UI",Roboto,system-ui,sans-serif;color:#1d1d1f;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}</style>${[...doc.querySelectorAll('head style')].map(s => s.outerHTML).join('')}</head>${doc.body.outerHTML}</html>`;
  },
  answer(m, msg, folder, kind) {
    const me = Setup.account.mail.toLowerCase(), from = Mime.addresses(msg.headers['reply-to'] || msg.headers.from), show = l => l.map(a => a.name ? `"${a.name.replace(/"/g, '')}" <${a.mail}>` : a.mail).join(', ');
    const own = a => a.mail.toLowerCase() === me, original = msg.html !== null ? msg.html : textToHtml(msg.text || ''), shown = f => f.cid && original.includes('cid:' + f.cid);
    const sender = Mime.addresses(msg.headers.from).map(a => a.name || a.mail).join(', '), prefix = kind === 'forward' ? 'Fwd: ' : 'Re: ';
    const subject = new RegExp(kind === 'forward' ? '^(fwd?|wg):' : '^(re|aw):', 'i').test(m.subject) ? m.subject : prefix + m.subject;
    const top = '<div><br></div><div><br></div>', lines = l => l.map(x => `<div>${escapeHtml(x)}</div>`).join('');
    if (kind === 'forward') return this.compose({ subject, inline: msg.files, files: msg.files.filter(f => !shown(f)).map(f => ({ ...f })), html: top + lines(['---------- Weitergeleitete Nachricht ----------', 'Von: ' + show(from), 'Datum: ' + m.date.toLocaleString('de'), 'Betreff: ' + m.subject, 'An: ' + show(Mime.addresses(msg.headers.to))]) + '<div><br></div>' + this.body(original) });
    const to = kind === 'all' ? [...from, ...Mime.addresses(msg.headers.to)].filter((a, i, l) => !own(a) && l.findIndex(b => b.mail.toLowerCase() === a.mail.toLowerCase()) === i) : from;
    this.compose({ to: show(to.length ? to : from), cc: kind === 'all' ? show(Mime.addresses(msg.headers.cc).filter(a => !own(a))) : '', subject, inReplyTo: msg.headers['message-id'], inline: msg.files,
      references: [msg.headers.references, msg.headers['message-id']].filter(Boolean).join(' '),
      html: top + lines([`Am ${m.date.toLocaleString('de', { dateStyle: 'medium', timeStyle: 'short' })} schrieb ${sender}:`]) + `<blockquote type="cite" style="margin:8px 0 0;padding-left:12px;border-left:2px solid #c7c7cc">${this.body(original)}</blockquote>`,
      sent: () => this.mark([m], folder, '\\Answered', 'answered', true) });
  },
  // Inhalt ohne <style>-Bloecke: die wuerden sonst auch den eigenen Text umgestalten.
  body(html, files = [], keepCid = true) {
    const doc = keepCid ? new DOMParser().parseFromString(html, 'text/html') : this.sanitize(html, files, true);
    doc.querySelectorAll('style,title').forEach(e => e.remove());
    return doc.body.innerHTML;
  },
  plain(html) {
    const d = new DOMParser().parseFromString(html, 'text/html'), tidy = t => t.replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    d.querySelectorAll('script,style').forEach(e => e.remove());
    d.querySelectorAll('br').forEach(e => e.replaceWith('\n')); d.querySelectorAll('li').forEach(e => e.prepend('• ')); d.querySelectorAll('p,div,tr,li,h1,h2,h3,blockquote').forEach(e => { e.append('\n'); if (e.previousSibling && e.previousSibling.nodeType === 3 && e.previousSibling.data.trim()) e.before('\n'); });
    d.querySelectorAll('div').forEach(e => { if (e.textContent === '\n\n') e.textContent = '\n'; });
    for (const q of [...d.querySelectorAll('blockquote')].reverse()) q.replaceWith('\n' + tidy(q.textContent).replace(/^/gm, '> ') + '\n');
    return tidy(d.body.textContent);
  },

  // ----- Schreiben -----
  async openDraft(m, folder) {
    this.sel = new Set([m.uid]); this.drawSel();
    const msg = await Imap.message(folder.raw, m.uid), html = msg.html !== null ? msg.html : textToHtml(msg.text || ''), show = k => Mime.addresses(msg.headers[k]).map(a => a.name ? `"${a.name.replace(/"/g, '')}" <${a.mail}>` : a.mail).join(', ');
    this.compose({ to: show('to'), cc: show('cc'), bcc: show('bcc'), subject: Mime.words(msg.headers.subject), html, inline: msg.files, files: msg.files.filter(f => !(f.cid && html.includes('cid:' + f.cid))), inReplyTo: msg.headers['in-reply-to'], references: msg.headers.references, draft: m.uid });
  },
  compose(init) {
    const files = init.files || [], known = h('datalist', { id: 'known' }), box = h('div', { class: 'files' }), note = h('span', { class: 'saved', role: 'status' });
    const input = (label, value, type = 'text') => h('input', { type, value: value || '', 'aria-label': label, oninput: () => later(), list: label !== 'Betreff' ? 'known' : null });
    const to = input('An', init.to), cc = input('Kopie', init.cc), bcc = input('Blindkopie', init.bcc), subject = input('Betreff', init.subject);
    const addFiles = async list => { for (const f of list) files.push({ name: f.name, type: f.type, bin: bytesToBin(new Uint8Array(await f.arrayBuffer())) }); draw(); later(); };
    const draw = () => box.replaceChildren(...files.map((f, i) => h('button', { type: 'button', title: 'Anhang entfernen', onclick: () => { files.splice(i, 1); draw(); later(); } }, icon('clip'), h('span', {}, f.name), icon('close'))));
    const picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: guard(async () => { const l = [...picker.files]; picker.value = ''; await addFiles(l); }) });

    // Der Text steht in einem abgeschotteten Rahmen: kein Code, und Bilder aus dem Internet bleiben aus dem Zitat heraus blockiert.
    const frame = h('iframe', { class: 'editor', title: 'Nachricht' }); frame.setAttribute('sandbox', 'allow-same-origin');
    frame.srcdoc = `<!DOCTYPE html><html lang="de"><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><meta name="viewport" content="width=device-width"><style>:root{color-scheme:light}html{background:#fff;height:100%}body{margin:0;padding:12px;min-height:100%;box-sizing:border-box;outline:0;font:15px/1.5 "Segoe UI",Roboto,system-ui,sans-serif;color:#1d1d1f;overflow-wrap:anywhere}img{max-width:100%;height:auto}img:not([src^="data:"]){display:none}</style></head><body contenteditable="true" role="textbox" aria-multiline="true" aria-label="Nachricht">${this.body(init.html || '<div><br></div>', init.inline || [], false)}</body></html>`;
    const doc = () => frame.contentDocument, raw = () => doc().body.innerHTML;
    const exec = (cmd, value) => { doc().body.focus(); doc().execCommand('styleWithCSS', false, true); doc().execCommand(cmd, false, value); marks(); later(); };
    const tool = (cmd, label, face) => h('button', { type: 'button', class: 'ib tool', title: label, 'aria-label': label, 'aria-pressed': 'false', 'data-cmd': cmd, onmousedown: e => e.preventDefault(), onclick: () => exec(cmd) }, face);
    const choice = (label, cmd, list) => h('select', { 'aria-label': label, title: label, onchange: e => { exec(cmd, e.target.value); e.target.selectedIndex = 0; } }, h('option', { value: '', disabled: true, selected: true }, label), list.map(([text, value]) => h('option', { value }, text)));
    const setLink = () => askText('Link einfügen', 'Adresse, z. B. www.beispiel.de', '', 'Einfügen', v => {
      const url = /^[^\s@/]+@[^\s@/]+$/.test(v) ? 'mailto:' + v : /^(https?|mailto):/i.test(v) ? v : 'https://' + v;
      if (/\s/.test(url)) throw new Error('Die Adresse darf keine Leerzeichen enthalten.');
      if (doc().getSelection().isCollapsed) exec('insertHTML', `<a href="${escapeHtml(url)}">${escapeHtml(v)}</a>&nbsp;`); else exec('createLink', url);
    });
    const bar = h('div', { class: 'format', role: 'toolbar', 'aria-label': 'Text formatieren' }, tool('bold', 'Fett', h('b', {}, 'F')), tool('italic', 'Kursiv', h('i', {}, 'K')), tool('underline', 'Unterstrichen', h('u', {}, 'U')), tool('strikeThrough', 'Durchgestrichen', h('s', {}, 'S')),
      tool('insertUnorderedList', 'Aufzählung', icon('bullets')), tool('insertOrderedList', 'Nummerierte Liste', icon('numbers')), h('button', { type: 'button', class: 'ib tool', title: 'Link einfügen', 'aria-label': 'Link einfügen', onmousedown: e => e.preventDefault(), onclick: setLink }, icon('link')),
      choice('Größe', 'fontSize', [['Klein', '2'], ['Normal', '3'], ['Groß', '5'], ['Sehr groß', '6']]), choice('Farbe', 'foreColor', [['Schwarz', '#1d1d1f'], ['Grau', '#6e6e73'], ['Rot', '#d02a20'], ['Orange', '#c25e00'], ['Grün', '#217a37'], ['Blau', '#0a66d8'], ['Violett', '#7d3cc8']]), tool('removeFormat', 'Formatierung entfernen', icon('plain')));
    const marks = () => { for (const b of bar.querySelectorAll('[data-cmd]')) if (b.dataset.cmd !== 'removeFormat') b.setAttribute('aria-pressed', String(doc().queryCommandState(b.dataset.cmd))); };

    const state = () => [to.value, cc.value, bcc.value, subject.value, raw(), files.map(f => f.name + f.bin.length).join('|')].join('\0');
    const message = id => { const html = this.body(raw(), [], false); return Mime.build({ id, from: { name: Setup.account.name, mail: Setup.account.mail }, to: Mime.addresses(to.value), cc: Mime.addresses(cc.value), bcc: id ? Mime.addresses(bcc.value) : [], subject: subject.value, text: this.plain(html), html, files, inReplyTo: init.inReplyTo, references: init.references }); };
    let first = null, saved = null, draft = init.draft || 0, timer = 0, ended = false, chain = Promise.resolve();
    const box2 = () => { const f = this.byRole('drafts'); if (!f) throw new Error('Der Ordner „Entwürfe“ fehlt.'); return f; };
    // Erst die neue Fassung ablegen, dann die alte entfernen: So geht bei einem Abbruch nichts verloren.
    const save = () => chain = chain.catch(() => {}).then(async () => {
      const now = state(), f = box2(), id = crypto.randomUUID(); if (now === saved) return;
      const uid = await Imap.append(f.raw, '\\Seen \\Draft', message(id)) || await Imap.byId(f.raw, `<${id}@${Setup.account.mail.split('@')[1]}>`), old = draft;
      draft = uid; saved = now; note.textContent = 'Entwurf gesichert um ' + new Date().toLocaleTimeString('de', { hour: '2-digit', minute: '2-digit' });
      if (old && uid) await Imap.erase(f.raw, [old]).catch(e => console.warn(e.message));
    });
    const auto = () => { clearTimeout(timer); if (!ended && first !== null && state() !== saved && (init.draft || state() !== first) && files.reduce((n, f) => n + f.bin.length, 0) < 3e6) save().catch(e => { note.textContent = 'Entwurf nicht gesichert: ' + e.message; }); };
    const later = () => { clearTimeout(timer); if (!ended) timer = setTimeout(auto, 10000); };
    const hidden = () => { if (document.hidden) auto(); };
    document.addEventListener('visibilitychange', hidden);
    const end = () => { ended = true; clearTimeout(timer); document.removeEventListener('visibilitychange', hidden); };
    const refresh = () => { if (this.folder && this.folder.role === 'drafts' && this.side.isConnected) this.load().catch(fail); };
    const dropDraft = async () => { await chain.catch(() => {}); if (draft) await Imap.erase(box2().raw, [draft]); draft = 0; };
    const cancel = () => {
      if (first === null || (state() === first && draft === (init.draft || 0))) { end(); close(); return; }
      dialog('Entwurf sichern?', h('p', {}, 'Du findest ihn danach unter „Entwürfe“, auch auf deinen anderen Geräten.'), [{ text: 'Weiterschreiben' },
        { text: init.draft ? 'Entwurf löschen' : 'Verwerfen', kind: 'danger', run: async () => { clearTimeout(timer); await dropDraft(); end(); close(); refresh(); } },
        { text: 'Entwurf sichern', kind: 'primary', run: async () => { clearTimeout(timer); await save(); end(); close(); refresh(); toast('Entwurf gesichert'); } }]);
    };
    const field = (l, i) => h('label', { class: 'line' }, l, i);
    draw();
    const close = dialog(init.draft ? 'Entwurf' : 'Neue E-Mail', h('div', { class: 'compose' }, field('An:', to), field('Kopie:', cc), field('Blindkopie:', bcc), field('Betreff:', subject), box, bar, frame, picker, known), [
      { text: 'Anhang', run: () => { picker.click(); return false; } }, { text: 'Abbrechen', run: () => { cancel(); return false; } },
      { text: 'Senden', kind: 'primary', run: async () => {
        if (first === null) throw new Error('Einen Moment, die Nachricht lädt noch.');
        const list = [to, cc, bcc].map(i => Mime.addresses(i.value));
        for (const [i, l] of [[to, list[0]], [cc, list[1]], [bcc, list[2]]]) if (i.value.trim() && (!l.length || l.some(a => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(a.mail)))) throw new Error('Bitte prüfe die Adresse: ' + i.value);
        const rcpt = [...new Set(list.flat().map(a => a.mail))];
        if (!rcpt.length) throw new Error('Bitte gib mindestens einen Empfänger an.');
        const data = message();
        if (data.length > 20 * 1048576) throw new Error('Die Nachricht ist zu groß. iCloud Mail erlaubt höchstens 20 MB einschließlich der Anhänge.');
        clearTimeout(timer);
        await Native.call('smtp', { from: Setup.account.mail, to: rcpt, data: btoa(data) });
        end(); toast('E-Mail gesendet');
        // Ab hier ist die Mail unterwegs: Fehler nur melden, das Fenster nicht zum erneuten Senden offen lassen.
        (async () => { const s = this.byRole('sent'); if (s) await Imap.append(s.raw, '\\Seen', data); if (init.sent) await init.sent(); })().catch(e => toast('Gesendet, aber nicht unter „Gesendet“ abgelegt: ' + e.message, true))
          .then(dropDraft).then(refresh).catch(e => toast('Gesendet, aber der Entwurf ließ sich nicht entfernen: ' + e.message, true));
      } }], () => { cancel(); return false; });
    bar.closest('dialog').classList.add('wide'); bar.closest('dialog').querySelector('.actions').prepend(note);
    frame.addEventListener('load', () => {
      const d = doc(); first = saved = state(); if (!init.draft) saved = null;
      d.addEventListener('input', () => { marks(); later(); }); d.addEventListener('selectionchange', marks);
      d.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } });
      d.addEventListener('click', e => { if (e.target.closest && e.target.closest('a')) e.preventDefault(); });
      d.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
      d.addEventListener('drop', guard(async e => { if (e.dataTransfer.files.length) { e.preventDefault(); await addFiles([...e.dataTransfer.files]); } }));
      d.addEventListener('paste', guard(async e => {
        const html = e.clipboardData.getData('text/html'), pics = [...e.clipboardData.files].filter(f => /^image\/(png|jpeg|gif|webp)$/.test(f.type));
        if (html) { e.preventDefault(); exec('insertHTML', this.body(html, [], false)); }
        else if (pics.length) { e.preventDefault(); for (const f of pics) exec('insertImage', `data:${f.type};base64,${btoa(bytesToBin(new Uint8Array(await f.arrayBuffer())))}`); }
      }));
      if (init.to || init.draft) { d.body.focus(); d.getSelection().collapse(d.body.firstChild || d.body, 0); }
    }, { once: true });
    if (!init.to && !init.draft) to.focus();
    this.contacts = Book.mails();
    this.contacts.then(l => known.replaceChildren(...l.map(value => h('option', { value }))), e => console.warn(e.message));
  }
};
