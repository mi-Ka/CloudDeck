'use strict';
const LABELS = { cell: 'Mobil', iphone: 'iPhone', home: 'Privat', work: 'Arbeit', main: 'Haupt', other: 'Andere', homepage: 'Webseite' };
const ContactsView = {
  all: [], groups: [], group: null, book: null, current: null, shown: [], sel: new Set(), anchor: null, picking: false, data: null, first: localStorage.getItem('kontakte-vorname') !== 'nein',
  async show(app) {
    this.side = h('div', { class: 'rows' }); this.box = h('div', { class: 'rows', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Kontakte', onkeydown: e => this.keys(e) });
    this.head = h('header', { class: 'tools' }); this.bulk = h('div', { class: 'bulk' });
    this.search = h('input', { type: 'search', placeholder: 'Alle Kontakte durchsuchen', 'aria-label': 'Kontakte durchsuchen', oninput: () => this.draw() });
    this.detail = h('section', { class: 'detail' });
    app.replaceChildren(h('nav', { class: 'side', 'aria-label': 'Listen' }, grip('side'), h('header', {}, sideToggle('desk'), h('i', { class: 'gap' }), viewMenu(() => this.load())), this.side),
      h('section', { class: 'list' }, grip('list'), this.head, h('div', { class: 'search' }, icon('search'), this.search), this.box, this.bulk), this.detail);
    this.sel.clear(); this.picking = false;
    pane(1); this.drawHead(); this.box.replaceChildren(spinner());
    if (await Book.load()) this.use();
    await this.resume();
  },
  // Beim Wechsel hierher nur abgleichen; die Liste steht schon da.
  async resume() { const seen = this.data; await Book.sync(); if (Book.data !== seen && !this.picking && !document.querySelector('dialog,.menu')) this.use(); },
  hide() { closeMenu(); },
  back() { if (!this.picking) return false; this.pick(false); return true; },
  async load(select) {
    if (!this.data) this.box.replaceChildren(spinner());
    await Book.sync(true); this.use(select);
  },
  use(select) {
    const r = this.data = Book.data, cards = r.cards.map(c => Book.read(c));
    this.book = r.book; this.all = cards.filter(c => !c.group); this.groups = cards.filter(c => c.group).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    this.group = this.group && this.groups.find(g => g.item.url === this.group.item.url) || null;
    this.sel.clear(); this.picking = false; this.sortAll();
    const c = this.all.find(x => x.item.url === (select || (this.current && this.current.item.url)));
    if (c) this.open(c, !select); else { this.current = null; this.many(); if (active === this && document.body.dataset.pane === '2') pane(1); }
  },
  sortAll() { const k = this.first ? 'byFirst' : 'sort'; this.all.sort((a, b) => a[k].localeCompare(b[k], 'de')); this.drawSide(); this.draw(); },
  inGroup(g) { const ids = new Set(g.members.map(u => u.toLowerCase())); return this.all.filter(c => ids.has(c.uid.toLowerCase())); },
  drawSide() {
    const item = (g, name, n) => h('button', { type: 'button', class: 'nav' + (g === this.group ? ' on' : ''), 'aria-current': g === this.group ? 'true' : null, onclick: () => { this.group = g; this.pick(false); this.drawSide(); this.box.scrollTop = 0; pane(1); },
      oncontextmenu: e => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ icon: 'plus', text: 'Neue Liste …', run: () => this.newList([]) }, ...(g ? [null, { icon: 'trash', text: 'Liste löschen …', danger: true, run: () => this.removeList(g) }] : [])]); } }, h('span', {}, name), h('b', { class: 'count' }, num(n)));
    this.side.replaceChildren(h('div', { class: 'section' }, h('h2', {}, 'Listen'), iconButton('plus', 'Neue Liste', () => this.newList([]))), item(null, 'Alle Kontakte', this.all.length), ...this.groups.map(g => item(g, g.name, this.inGroup(g).length)));
  },
  drawHead() {
    this.head.replaceChildren(iconButton('back', 'Listen', () => pane(0), { class: 'ib phone' }), sideToggle('back'), h('i', { class: 'gap' }), h('button', { type: 'button', class: 'pill', onclick: () => this.pick(!this.picking) }, this.picking ? 'Fertig' : 'Auswählen'),
      iconButton('sort', 'Sortieren', e => menuBelow(e.currentTarget, [['Nach Vorname sortieren', true], ['Nach Nachname sortieren', false]].map(([text, v]) => ({ icon: v === this.first ? 'select' : 'sort', text, run: () => { this.first = v; localStorage.setItem('kontakte-vorname', v ? 'ja' : 'nein'); this.sortAll(); } })))),
      iconButton('plus', 'Neuer Kontakt', () => this.edit(null), { class: 'ib phone' }));
    const n = this.sel.size, b = (text, run, extra = {}) => h('button', { type: 'button', class: 'link', disabled: !n, onclick: e => run(this.selected(), e), ...extra }, text);
    this.bulk.hidden = !this.picking; this.box.classList.toggle('picking', this.picking);
    this.bulk.replaceChildren(...(this.picking ? [h('span', {}, n ? num(n) + ' ausgewählt' : 'Kontakte auswählen'), b('Exportieren', guard(cs => this.exportCards(cs))), b('Liste', (cs, e) => menuBelow(e.target, this.listItems(cs))), b('Löschen', guard(cs => this.removeCards(cs)))] : []));
  },
  draw() {
    const q = this.search.value.trim().toLocaleLowerCase('de'), digits = q.replace(/\D/g, ''), base = this.group ? this.inGroup(this.group) : this.all;
    this.shown = q ? base.filter(c => [c.name, c.org, ...c.mails.map(m => m.value)].some(v => v.toLocaleLowerCase('de').includes(q)) || (digits.length > 2 && c.phones.some(p => p.value.replace(/\D/g, '').includes(digits)))) : base;
    let letter = ''; const out = [], top = this.box.scrollTop;
    for (const c of this.shown) {
      const l = ((this.first ? c.byFirst : c.sort).normalize('NFD')[0] || '#').toUpperCase(), g = /[A-Z]/.test(l) ? l : '#';
      if (g !== letter) out.push(h('div', { class: 'letter', role: 'presentation' }, letter = g));
      out.push(this.row(c));
    }
    this.box.replaceChildren(...(out.length ? out : [empty(q ? 'Keine Treffer' : 'Keine Kontakte')]));
    this.box.scrollTop = top; this.drawHead();
  },
  nameOf(c) { const n = c.first && c.name.startsWith(c.first + ' ') ? [c.first, c.name.slice(c.first.length)] : null; return n ? (this.first ? [h('b', {}, n[0]), n[1]] : [n[0], h('b', {}, n[1])]) : h('b', {}, c.name); },
  row(c) {
    const on = this.sel.has(c.item.url), el = h('div', { role: 'option', 'aria-selected': String(on), tabindex: this.anchor === c || (!this.anchor && this.shown[0] === c) ? '0' : '-1', class: 'person' + (on ? ' on' : ''), 'data-url': c.item.url, onclick: e => this.click(c, e), oncontextmenu: e => { e.preventDefault(); this.context(c, e.clientX, e.clientY); } },
      h('i', { class: 'tick' }, icon('select')), avatar(c.name, c.photo), h('span', {}, this.nameOf(c)), c.org && c.org !== c.name ? h('small', {}, c.org) : null);
    longPress(el, (x, y) => this.context(c, x, y));
    return el;
  },
  selected() { return this.all.filter(c => this.sel.has(c.item.url)); },
  drawSel() { for (const e of this.box.querySelectorAll('.person')) { const on = this.sel.has(e.dataset.url); e.classList.toggle('on', on); e.setAttribute('aria-selected', String(on)); e.tabIndex = this.anchor && this.anchor.item.url === e.dataset.url ? 0 : -1; } this.drawHead(); },
  click(c, e) {
    const url = c.item.url;
    if (e.shiftKey && this.anchor) { const i = this.shown.indexOf(this.anchor), j = this.shown.indexOf(c); this.sel = new Set(this.shown.slice(Math.min(i, j), Math.max(i, j) + 1).map(x => x.item.url)); return this.many(); }
    this.anchor = c;
    if (e.ctrlKey || e.metaKey || this.picking) { if (!this.sel.delete(url)) this.sel.add(url); return this.many(); }
    this.open(c);
  },
  many() {
    this.drawSel(); const n = this.sel.size;
    if (n === 1 && this.current && this.sel.has(this.current.item.url)) return;
    this.current = null;
    this.detail.replaceChildren(this.toolbar(null), n ? h('div', { class: 'empty many' }, h('div', {}, h('p', {}, n === 1 ? '1 Kontakt ausgewählt' : num(n) + ' Kontakte ausgewählt'), h('div', { class: 'choices' }, h('button', { type: 'button', class: 'link', onclick: guard(() => this.exportCards(this.selected())) }, 'vCard exportieren'), h('button', { type: 'button', class: 'link', onclick: e => menuBelow(e.target, this.listItems(this.selected())) }, 'Zur Liste hinzufügen'), h('button', { type: 'button', class: 'link danger', onclick: guard(() => this.removeCards(this.selected())) }, 'Löschen')))) : empty('Kein Kontakt ausgewählt'));
  },
  closeDetail() { this.sel.clear(); this.many(); pane(1); },
  pick(on, c) { this.picking = on; this.sel = new Set(on && c ? [c.item.url] : []); this.current = null; this.draw(); this.many(); },
  keys(e) {
    const i = this.shown.indexOf(this.anchor), go = c => { this.click(c, {}); const r = this.box.querySelector('.person.on'); if (r) { r.focus({ preventScroll: true }); r.scrollIntoView({ block: 'nearest' }); } };
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !this.picking) { const c = this.shown[i + (e.key === 'ArrowDown' ? 1 : -1)]; e.preventDefault(); if (c) go(c); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); this.sel = new Set(this.shown.map(c => c.item.url)); this.many(); }
    else if (e.key === 'Delete' && this.sel.size) guard(() => this.removeCards(this.selected()))();
    else if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.url) { e.preventDefault(); const c = this.shown.find(x => x.item.url === e.target.dataset.url); if (c) this.click(c, e); }
    else if (e.key === 'Escape' && this.sel.size) this.pick(false);
  },
  context(c, x, y) {
    const cs = this.sel.has(c.item.url) ? this.selected() : [c], one = cs.length === 1, n = one ? 'Kontakt ' : num(cs.length) + ' Kontakte ';
    openMenu(x, y, [...(one ? [{ icon: 'compose', text: 'Bearbeiten …', run: () => this.edit(c) }, c.mails.length && { icon: 'unread', text: 'E-Mail schreiben', run: () => this.mail(c) }].filter(Boolean) : []), null,
      { icon: 'share', text: 'vCard exportieren …', run: () => this.exportCards(cs) }, { icon: 'folder', text: 'Zur Liste hinzufügen …', run: () => openMenu(x, y, this.listItems(cs)) },
      ...(this.group ? [{ icon: 'minus', text: 'Aus dieser Liste entfernen', run: () => this.setMembers(this.group, [], cs) }] : []), ...(this.picking ? [] : [{ icon: 'select', text: 'Mehrere auswählen', run: () => this.pick(true, c) }]), null,
      { icon: 'trash', text: n + 'löschen …', danger: true, run: () => this.removeCards(cs) }], one ? '' : n + 'ausgewählt');
  },
  listItems(cs) { return [...this.groups.map(g => ({ icon: 'folder', text: g.name, run: () => this.setMembers(g, cs, []) })), null, { icon: 'plus', text: 'Neue Liste …', run: () => this.newList(cs) }]; },
  newList(cs) {
    askText('Neue Liste', 'Name', '', 'Anlegen', async name => {
      if (!this.book) throw new Error('Kein Adressbuch gefunden.');
      const g = Vcard.group(name);
      await Dav.put(new URL(g.uid + '.vcf', this.book).href, 'text/vcard', Vcard.members(g.text, cs.map(c => c.uid).filter(Boolean)));
      toast('Liste angelegt: ' + name); await this.load();
    });
  },
  async setMembers(g, add, remove) { const ids = l => l.map(c => c.uid).filter(Boolean); await Dav.put(g.item.url, 'text/vcard', Vcard.members(g.item.data, ids(add), ids(remove)), g.item.etag); toast(add.length ? `Zu „${g.name}“ hinzugefügt` : `Aus „${g.name}“ entfernt`); await this.load(); },
  async removeList(g) { if (!await confirmDialog('Liste löschen?', `Die Liste „${g.name}“ wird gelöscht. Die Kontakte darin bleiben erhalten.`, 'Löschen')) return; await Dav.remove(g.item.url, g.item.etag); this.group = null; toast('Liste gelöscht'); await this.load(); },
  async exportCards(cs) {
    if (!cs.length) return;
    const name = cs.length === 1 ? cs[0].name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 80) : 'Kontakte';
    if (await Native.call('save', { name: name + '.vcf', type: 'text/vcard', data: b64utf8(cs.map(c => c.item.data.trim() + '\r\n').join('')) })) toast('Exportiert: ' + name + '.vcf');
  },
  async removeCards(cs) {
    if (!cs.length || !await confirmDialog(cs.length === 1 ? 'Kontakt löschen?' : num(cs.length) + ' Kontakte löschen?', (cs.length === 1 ? `„${cs[0].name}“ wird` : 'Die ausgewählten Kontakte werden') + ' auf allen deinen Geräten gelöscht.', 'Löschen')) return false;
    let done = 0;
    try { for (const c of cs) { await Dav.remove(c.item.url, c.item.etag); done++; } } finally { if (done) toast(done === 1 ? 'Kontakt gelöscht' : num(done) + ' Kontakte gelöscht'); if (this.current && cs.includes(this.current)) this.current = null; await this.load(); }
    return true;
  },
  mail: (c, to) => MailView.compose({ to: to || c.mails[0].value }),
  toolbar(c) {
    return h('header', { class: 'tools' }, iconButton('back', 'Zurück', () => pane(1), { class: 'ib phone' }), iconButton('plus', 'Neuer Kontakt', () => this.edit(null), { class: 'ib desk' }), h('i', { class: 'gap' }),
      h('button', { type: 'button', class: 'pill', disabled: !c, onclick: () => this.edit(c) }, 'Bearbeiten'), iconButton('more', 'Mehr', e => { const r = e.currentTarget.getBoundingClientRect(); this.context(c, r.left, r.bottom + 4); }, { disabled: !c }));
  },
  open(c, stay) {
    this.current = c; this.anchor = c; this.sel = new Set([c.item.url]); this.drawSel(); if (!stay) pane(2);
    const go = url => () => Native.call('open', { url }).catch(fail), row = (k, v) => h('div', { class: 'kv' }, h('span', {}, k), h('div', {}, v)), link = (t, fn) => h('button', { type: 'button', class: 'link', onclick: fn }, t);
    const label = (l, d) => LABELS[l.toLowerCase()] || l || d, tel = p => go('tel:' + p.value.replace(/[^\d+*#]/g, '')), round = (i, text, fn) => h('button', { type: 'button', class: 'round', disabled: !fn, onclick: fn, title: text, 'aria-label': text }, icon(i));
    this.detail.replaceChildren(this.toolbar(c),
      h('div', { class: 'scroll card' }, h('div', { class: 'big' }, avatar(c.name, c.photo), h('h2', {}, c.name), c.org && c.org !== c.name ? h('p', { class: 'muted' }, c.org) : null, h('div', { class: 'rounds' }, round('phone', 'Anrufen', c.phones[0] && tel(c.phones[0])), round('unread', 'E-Mail schreiben', c.mails[0] && (() => this.mail(c))))),
        c.phones.map(p => row(label(p.label, 'Telefon'), link(p.value, tel(p)))),
        c.mails.map(m => row(label(m.label, 'E-Mail'), link(m.value, () => this.mail(c, m.value)))),
        c.addresses.map(a => row(label(a.label, 'Adresse'), h('button', { type: 'button', class: 'link', title: 'In Karten öffnen', onclick: guard(() => Maps.open(a.value)) }, a.value))), c.urls.map(u => row(label(u.label, 'Webseite'), /^https?:/i.test(u.value) ? link(u.value, go(u.value)) : u.value)),
        c.bday ? row('Geburtstag', (b => b.d ? new Date(b.y || 1604, b.m, b.d, 12).toLocaleDateString('de', b.y ? { dateStyle: 'long' } : { day: 'numeric', month: 'long' }) : c.bday)(Vcard.birth(c))) : null, c.note ? row('Notizen', c.note) : null));
  },
  edit(c) {
    const input = (label, value, type = 'text') => h('input', { type, value: value || '', placeholder: label, 'aria-label': label, class: 'field' });
    const f = { first: input('Vorname', c && c.first), last: input('Nachname', c && c.last), org: input('Firma', c && c.org), bday: input('Geburtstag', c && c.bday, 'date'), note: h('textarea', { rows: 4, class: 'field', 'aria-label': 'Notizen', value: c ? c.note : '' }) };
    // Eine Gruppe gleichartiger Zeilen: entfernen (rot), Bezeichnung, Wert, hinzufuegen (gruen).
    const group = (name, labels, items, make) => {
      const box = h('div'), list = [];
      const add = x => {
        const old = x ? x.label : labels[0], known = labels.find(l => l === old.toLowerCase()), fields = make(x), e = { x, fields };
        e.label = h('select', { class: 'field', 'aria-label': 'Bezeichnung' }, [...(known ? [] : [h('option', { value: old }, LABELS[old.toLowerCase()] || old || name)]), ...labels.map(l => h('option', { value: l }, LABELS[l]))]); e.label.value = known || old; e.was = e.label.value;
        e.el = h('div', { class: 'entry' }, h('button', { type: 'button', class: 'minus', title: name + ' entfernen', 'aria-label': name + ' entfernen', onclick: () => { e.el.remove(); list.splice(list.indexOf(e), 1); } }, icon('minus')), e.label, h('div', { class: 'values' }, fields.els));
        list.push(e); box.append(e.el); return e;
      };
      items.forEach(add);
      return { el: h('div', {}, box, h('button', { type: 'button', class: 'addrow', onclick: () => add().fields.els[0].focus() }, h('i', {}, icon('plus')), name + ' hinzufügen')), read: () => list.map(e => ({ raw: e.x && e.label.value === e.was ? e.x.raw : undefined, label: e.label.value, ...e.fields.read() })) };
    };
    const simple = (name, type) => x => { const i = input(name, x && x.value, type); return { els: [i], read: () => ({ value: i.value.trim() }) }; };
    const address = x => { const p = x ? x.parts : [], s = h('textarea', { rows: 2, class: 'field', placeholder: 'Straße', 'aria-label': 'Straße', value: p[2] || '' }), zip = input('PLZ', p[5]), city = input('Ort', p[3]), land = input('Land', p[6]);
      return { els: [s, zip, city, land], read: () => ({ parts: [p[0] || '', p[1] || '', s.value.trim(), city.value.trim(), p[4] || '', zip.value.trim(), land.value.trim()] }) }; };
    const phones = group('Telefonnummer', ['cell', 'iphone', 'home', 'work', 'main', 'other'], c ? c.phones : [], simple('Telefon', 'tel')), mails = group('E-Mail-Adresse', ['home', 'work', 'other'], c ? c.mails : [], simple('E-Mail', 'email')),
      urls = group('URL', ['home', 'work', 'other'], c ? c.urls : [], simple('URL', 'url')), addresses = group('Adresse', ['home', 'work', 'other'], c ? c.addresses : [], address);
    const close = dialog(c ? 'Kontakt bearbeiten' : 'Neuer Kontakt', h('div', { class: 'person-form' }, h('div', { class: 'big' }, avatar(c ? c.name : '?', c && c.photo)), h('div', { class: 'two' }, f.first, f.last), f.org, phones.el, mails.el, urls.el, addresses.el, h('label', { class: 'line' }, 'Geburtstag', f.bday), h('label', { class: 'notes' }, 'Notizen', f.note)), [
      ...(c ? [{ text: 'Löschen', kind: 'danger', run: async () => { if (await this.removeCards([c])) close(); return false; } }] : []),
      { text: 'Abbrechen' }, { text: 'Sichern', kind: 'primary', run: async () => {
        const data = { first: f.first.value.trim(), last: f.last.value.trim(), org: f.org.value.trim(), bday: f.bday.value || (c && !/^\d{4}-\d\d-\d\d$/.test(c.bday) ? c.bday : ''), note: f.note.value.trim(), phones: phones.read(), mails: mails.read(), urls: urls.read(), addresses: addresses.read() };
        if (![data.first, data.last, data.org, ...data.mails.map(m => m.value)].some(Boolean)) throw new Error('Bitte gib einen Namen, eine Firma oder E-Mail an.');
        if (!c && !this.book) throw new Error('Kein Adressbuch gefunden.');
        const url = c ? c.item.url : new URL(crypto.randomUUID().toUpperCase() + '.vcf', this.book).href;
        await Dav.put(url, 'text/vcard', Vcard.write(data, c && c.item.data), c && c.item.etag);
        toast('Gesichert'); await this.load(url);
      } }]);
    f.first.focus();
  }
};
