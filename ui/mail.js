'use strict';
const ROLE = { inbox: 'Eingang', drafts: 'Entwürfe', sent: 'Gesendet', junk: 'Spam', trash: 'Papierkorb', archive: 'Archiv' };
const FILTER = { UNSEEN: 'Ungelesen', FLAGGED: 'Markiert' };
const FACES = ['#c98a12', '#b856b0', '#5b7fc7', '#7d5ce0', '#cf7431', '#2f8f83', '#c4505f', '#4c8a3f'];
const num = n => n.toLocaleString('de');
const MailView = {
  root: 1, folders: [], folder: null, uids: [], rows: [], current: null, query: '', filter: '', token: 0, timer: null, contacts: null, unread: 0,
  sel: new Set(), anchor: null, picking: false, drag: null,

  async show(app) {
    this.side = h('nav', { class: 'side', 'aria-label': 'Postfächer' }); this.sideRows = h('div', { class: 'rows' });
    this.listBox = h('div', { class: 'rows', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Nachrichten', onkeydown: e => this.keys(e), onscroll: () => { const b = this.listBox; if (b.scrollTop + b.clientHeight > b.scrollHeight - 400) this.more(); } });
    this.title = h('h1', {}); this.info = h('div', { class: 'info' });
    this.search = h('input', { type: 'search', placeholder: 'Suchen', 'aria-label': 'Mails durchsuchen', onchange: guard(() => { this.query = this.search.value.trim(); return this.load(); }) });
    this.filterButton = iconButton('filter', 'Nur ungelesene anzeigen', guard(() => { this.filter = this.filter ? '' : 'UNSEEN'; return this.load(); }));
    this.pickButton = h('button', { type: 'button', class: 'pill touch', onclick: () => this.pick(!this.picking) }, 'Auswählen');
    this.bulk = h('div', { class: 'bulk' });
    this.detail = h('section', { class: 'detail' });
    this.side.append(h('header', {}, sideToggle('desk'), h('h1', { class: 'phone' }, 'Postfächer'), h('i', { class: 'gap' }), viewMenu(() => this.load())), this.sideRows);
    app.replaceChildren(this.side,
      h('section', { class: 'list' }, h('header', {}, iconButton('back', 'Postfächer', () => pane(0), { class: 'ib phone' }), sideToggle('back'), h('div', { class: 'search' }, icon('search'), this.search), iconButton('compose', 'Neue E-Mail', () => this.compose({}), { class: 'ib phone' })),
        h('div', { class: 'head' }, h('div', {}, this.title, this.info), this.pickButton, this.filterButton), this.listBox, this.bulk),
      this.detail);
    this.filter = this.query = ''; this.clearDetail();
    pane(1);
    this.listBox.replaceChildren(spinner());
    await this.loadFolders();
    this.folder = this.byRole('inbox') || this.folders[0];
    this.drawSide();
    clearInterval(this.timer);
    this.timer = setInterval(() => { if (!document.hidden && !this.query && !this.filter && !this.drag && !document.querySelector('.menu') && this.listBox.scrollTop < 50) this.load(true).catch(e => console.warn(e.message)); }, 60000);
    await this.load();
    this.countAll().catch(e => console.warn(e.message));
  },
  hide() { clearInterval(this.timer); this.token++; closeMenu(); },
  back() { if (!this.picking) return false; this.pick(false); return true; },
  byRole(r) { return this.folders.find(f => f.role === r); },
  label: f => ROLE[f.role] || f.name,

  // ----- Postfaecher -----
  async loadFolders() {
    const old = this.folders, order = Object.keys(ROLE);
    // Vorhandene Objekte weiterverwenden: offene Ansichten und Dialoge vergleichen Ordner per Objekt.
    this.folders = (await Imap.folders()).map(f => { const o = old.find(x => x.raw === f.raw); return o ? Object.assign(o, f) : { ...f, unread: 0 }; });
    this.folders.sort((a, b) => (a.role ? order.indexOf(a.role) : 9) - (b.role ? order.indexOf(b.role) : 9) || a.name.localeCompare(b.name, 'de'));
  },
  async countAll() {
    const token = this.side;
    for (const f of this.folders) {
      if (f.role === 'inbox' || f.role === 'sent' || f.role === 'drafts') continue;
      const n = await Imap.unseen(f.raw).catch(() => 0);
      if (token !== this.side || !this.side.isConnected) return;
      if (n !== f.unread) { f.unread = n; this.drawSide(); }
    }
  },
  async recount(...folders) { for (const f of folders) if (f && f.role !== 'inbox' && f.role !== 'sent' && f.role !== 'drafts') f.unread = await Imap.unseen(f.raw).catch(() => f.unread); this.drawSide(); },
  navRow(f) {
    const unread = f.role === 'inbox' ? this.unread : f.unread, can = () => this.drag && f !== this.folder;
    return h('button', {
      type: 'button', class: 'nav' + (f === this.folder ? ' on' : ''), 'aria-current': f === this.folder ? 'true' : null, title: this.label(f),
      onclick: guard(() => { this.folder = f; this.filter = this.query = this.search.value = ''; this.pick(false); this.clearDetail(); this.drawSide(); pane(1); return this.load(); }),
      oncontextmenu: e => { e.preventDefault(); if (!f.role) openMenu(e.clientX, e.clientY, [{ icon: 'compose', text: 'Ordner umbenennen …', run: () => this.renameFolder(f) }, { icon: 'plus', text: 'Neuer Ordner …', run: () => this.newFolder() }]); },
      ondragover: e => { if (can()) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; e.currentTarget.classList.add('drop'); } },
      ondragleave: e => e.currentTarget.classList.remove('drop'),
      ondrop: guard(async e => { e.preventDefault(); e.currentTarget.classList.remove('drop'); if (!can()) return; const ms = this.drag; this.drag = null; await this.moveTo(ms, this.folder, f); })
    }, icon(f.role || 'folder'), h('span', {}, this.label(f)), unread ? h('b', { class: 'count' }, num(unread)) : null);
  },
  drawSide() {
    const top = this.sideRows.scrollTop, own = this.folders.filter(f => !f.role);
    this.sideRows.replaceChildren(...this.folders.filter(f => f.role).map(f => this.navRow(f)),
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
  async refreshFolders() { await this.loadFolders(); if (!this.folders.includes(this.folder)) { this.folder = this.byRole('inbox') || this.folders[0]; await this.load(); } this.drawSide(); },
  async badge() { this.unread = await Native.call('badge'); this.drawSide(); this.drawInfo(); },

  // ----- Liste -----
  async load(quiet) {
    const token = ++this.token, folder = this.folder;
    this.title.textContent = this.label(folder);
    this.filterButton.classList.toggle('active', !!this.filter); this.filterButton.setAttribute('aria-pressed', String(!!this.filter));
    if (!quiet) { this.anchor = null; this.picking = false; this.clearDetail(); this.info.textContent = ''; this.listBox.replaceChildren(spinner()); }
    const size = Math.max(40, quiet ? Math.min(this.rows.length, 200) : 0);
    const uids = await Imap.search(folder.raw, this.query, this.filter), rows = await Imap.list(folder.raw, uids.slice(0, size));
    if (token !== this.token) return;
    this.uids = uids; this.rows = rows; this.loading = false; this.next = Math.min(size, uids.length);
    for (const u of [...this.sel]) if (!rows.some(r => r.uid === u)) this.sel.delete(u);
    this.drawRows(); this.drawInfo(); this.drawBulk();
    if (folder.role !== 'inbox') { const n = (await Imap.search(folder.raw, '', 'UNSEEN')).length; if (token !== this.token) return; folder.unread = n; this.drawInfo(); }
    this.badge().catch(e => console.warn(e.message));
  },
  drawInfo() {
    const n = this.uids.length, unread = this.folder.role === 'inbox' ? this.unread : this.folder.unread;
    if (this.filter) return this.info.replaceChildren('Gefiltert nach: ', h('button', { type: 'button', class: 'link', onclick: e => menuBelow(e.currentTarget, Object.entries(FILTER).map(([k, text]) => ({ icon: k === 'UNSEEN' ? 'unread' : 'flag', text, run: () => { this.filter = k; return this.load(); } }))) }, FILTER[this.filter]));
    this.info.textContent = this.query ? num(n) + ' Treffer' : `${num(n)} ${n === 1 ? 'Nachricht' : 'Nachrichten'}` + (unread ? `, ${num(unread)} ungelesen` : '');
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
      this.next = this.uids.filter(u => u >= part[part.length - 1]).length; this.rows.push(...fresh);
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
      onclick: guard(e => this.click(m, e)), oncontextmenu: e => { e.preventDefault(); this.context(m, e.clientX, e.clientY); },
      ondragstart: e => {
        this.drag = this.sel.has(m.uid) ? this.selected() : [m];
        e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', m.subject);
        const ghost = h('div', { class: 'ghost' }, this.drag.length === 1 ? m.subject || 'Kein Betreff' : this.drag.length + ' Nachrichten');
        document.body.append(ghost); e.dataTransfer.setDragImage(ghost, -12, -8); setTimeout(() => ghost.remove());
      }, ondragend: () => { this.drag = null; } },
      h('span', { class: 'dot', role: m.seen ? null : 'img', 'aria-label': m.seen ? null : 'Ungelesen' }), h('span', { class: 'tick' }, icon('select')), this.face(who[0] || {}),
      h('div', { class: 'text' }, h('div', { class: 'top' }, h('span', { class: 'who' }, who.map(a => a.name || a.mail).join(', ') || 'Unbekannt'), h('time', {}, this.when(m.date)),
        h('button', { type: 'button', class: 'dots3', tabindex: '-1', 'aria-label': 'Aktionen', title: 'Aktionen', onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); this.context(m, r.left, r.bottom + 4); } }, icon('more'))),
        h('div', { class: 'top' }, h('span', { class: 'subject' }, m.subject || 'Kein Betreff'), h('span', { class: 'marks' }, m.answered && icon('reply'), m.attach && icon('clip'), m.flagged && h('span', { class: 'flagged', role: 'img', 'aria-label': 'Markiert' }, icon('flag')))), h('span', { class: 'preview' }, m.preview)));
    this.longPress(el, m);
    return el;
  },
  // Langes Druecken auf dem Handy oeffnet dasselbe Menue wie der Rechtsklick.
  longPress(el, m) {
    let timer, fired = false;
    const stop = () => clearTimeout(timer);
    el.addEventListener('touchstart', e => { fired = false; stop(); if (e.touches.length === 1) { const { clientX: x, clientY: y } = e.touches[0]; timer = setTimeout(() => { fired = true; if (!document.querySelector('.menu')) this.context(m, x, y); }, 600); } }, { passive: true });
    el.addEventListener('touchmove', stop, { passive: true }); el.addEventListener('touchcancel', stop);
    el.addEventListener('touchend', e => { stop(); if (fired) e.preventDefault(); });
  },
  drawRows() {
    const focus = this.listBox.contains(document.activeElement), top = this.listBox.scrollTop;
    this.listBox.replaceChildren(...(this.rows.length ? this.rows.map(r => this.row(r)) : [empty(this.query || this.filter ? 'Keine Treffer' : 'Keine E-Mails')]));
    this.listBox.scrollTop = top;
    if (focus) this.focusRow(this.anchor);
  },
  rowEl(uid) { return this.listBox.querySelector(`[data-uid="${uid}"]`); },
  focusRow(uid) { const e = this.rowEl(uid); if (e) { e.tabIndex = 0; e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'nearest' }); } },
  redraw(m) { const old = this.rowEl(m.uid), r = this.rows.find(x => x.uid === m.uid); if (old && r) { const focus = old === document.activeElement; const e = this.row(r); old.replaceWith(e); if (focus) e.focus({ preventScroll: true }); } },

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
  bulkButtons(short) {
    const button = (text, run) => h('button', { type: 'button', class: 'link', disabled: !this.sel.size, onclick: guard(e => run(this.selected(), e)) }, text);
    return [button('Markieren', (ms, e) => menuBelow(e.target, this.markItems(ms, this.folder))), button('Bewegen', ms => this.askMove(ms, this.folder)), button(this.folder.role === 'trash' ? 'Löschen' : short ? 'Papierkorb' : 'In Papierkorb bewegen', ms => this.trash(ms, this.folder))];
  },
  drawBulk() { this.bulk.replaceChildren(...(this.picking ? [h('span', {}, this.sel.size ? num(this.sel.size) + ' ausgewählt' : 'Auswählen'), ...this.bulkButtons(true)] : [])); this.bulk.hidden = !this.picking; this.listBox.classList.toggle('picking', this.picking); this.pickButton.textContent = this.picking ? 'Fertig' : 'Auswählen'; },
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
      ...(list && !this.picking ? [null, { icon: 'select', text: 'Mehrere auswählen', run: () => this.pick(true, ms[0]) }] : []).filter(() => one && touch()), null,
      { icon: 'trash', text: folder.role === 'trash' ? n + 'endgültig löschen …' : n + 'in Papierkorb bewegen', danger: true, run: () => this.trash(ms, folder) }].filter(x => x !== false && x !== undefined);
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
  async openMail(m) {
    const folder = this.folder;
    this.current = { ...m, folder }; this.sel = new Set([m.uid]); this.drawSel();
    this.detail.replaceChildren(this.toolbar([]), spinner()); pane(2);
    let msg;
    try { msg = await Imap.message(folder.raw, m.uid); } catch (e) { if (this.current && this.current.uid === m.uid) this.detail.replaceChildren(this.toolbar([]), empty(e.message)); throw e; }
    if (!this.current || this.current.uid !== m.uid || this.current.folder !== folder) return;
    this.current.msg = msg;
    this.render(m, msg, false);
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
    if (key === 'seen') { if (folder.role === 'inbox') await this.badge(); else { await this.recount(folder); this.drawInfo(); } }
  },
  gone(uids, folder) {
    if (folder !== this.folder) return;
    const had = new Set(uids), i = this.rows.findIndex(r => had.has(r.uid)), focus = this.listBox.contains(document.activeElement) || document.activeElement === document.body;
    this.next -= this.uids.slice(0, this.next).filter(u => had.has(u)).length;
    this.uids = this.uids.filter(u => !had.has(u)); this.rows = this.rows.filter(r => !had.has(r.uid));
    for (const u of uids) { this.sel.delete(u); const e = this.rowEl(u); if (e) e.remove(); }
    if (had.has(this.anchor)) { const n = this.rows[Math.min(Math.max(i, 0), this.rows.length - 1)]; this.anchor = n ? n.uid : null; }
    if (!this.current || had.has(this.current.uid)) { this.current = null; this.drawMany(); pane(1); }
    if (this.picking) this.picking = false;
    this.drawSel(); if (focus && this.anchor !== null) this.focusRow(this.anchor);
    if (!this.rows.length) { if (this.uids.length) this.load(true).catch(fail); else this.drawRows(); } else if (this.listBox.scrollHeight <= this.listBox.clientHeight + 400) this.more();
    this.drawInfo();
  },
  async moveTo(ms, folder, target) {
    if (!target || !ms.length || target === folder) return;
    const uids = ms.map(m => m.uid);
    try { await Imap.move(folder.raw, uids, target.raw); } catch (e) { if (folder === this.folder) this.load(true).catch(x => console.warn(x.message)); throw e; }
    this.gone(uids, folder); toast((ms.length === 1 ? 'Bewegt nach „' : num(ms.length) + ' Nachrichten bewegt nach „') + this.label(target) + '“');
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
  answer(m, msg, folder, kind) {
    const me = Setup.account.mail.toLowerCase(), from = Mime.addresses(msg.headers['reply-to'] || msg.headers.from), show = l => l.map(a => a.name ? `"${a.name.replace(/"/g, '')}" <${a.mail}>` : a.mail).join(', ');
    const own = a => a.mail.toLowerCase() === me, text = msg.text !== null ? msg.text : this.plain(msg.html || '');
    const sender = Mime.addresses(msg.headers.from).map(a => a.name || a.mail).join(', '), prefix = kind === 'forward' ? 'Fwd: ' : 'Re: ';
    const subject = new RegExp(kind === 'forward' ? '^(fwd?|wg):' : '^(re|aw):', 'i').test(m.subject) ? m.subject : prefix + m.subject;
    if (kind === 'forward') return this.compose({ subject, files: msg.files.map(f => ({ ...f })), text: `\n\n---------- Weitergeleitete Nachricht ----------\nVon: ${show(from)}\nDatum: ${m.date.toLocaleString('de')}\nBetreff: ${m.subject}\nAn: ${show(Mime.addresses(msg.headers.to))}\n\n${text}` });
    const to = kind === 'all' ? [...from, ...Mime.addresses(msg.headers.to)].filter((a, i, l) => !own(a) && l.findIndex(b => b.mail.toLowerCase() === a.mail.toLowerCase()) === i) : from;
    this.compose({ to: show(to.length ? to : from), cc: kind === 'all' ? show(Mime.addresses(msg.headers.cc).filter(a => !own(a))) : '', subject, inReplyTo: msg.headers['message-id'],
      references: [msg.headers.references, msg.headers['message-id']].filter(Boolean).join(' '), text: `\n\nAm ${m.date.toLocaleString('de', { dateStyle: 'medium', timeStyle: 'short' })} schrieb ${sender}:\n${text.replace(/\s+$/, '').replace(/^/gm, '> ')}`,
      sent: () => this.mark([m], folder, '\\Answered', 'answered', true) });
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
