'use strict';
const ContactsView = {
  root: 1, all: [], book: null, current: null,
  async show(app) {
    this.box = h('div', { class: 'rows' }); this.count = h('small', { class: 'muted' });
    this.search = h('input', { type: 'search', placeholder: 'Suchen', 'aria-label': 'Kontakte durchsuchen', oninput: () => this.draw() });
    this.detail = h('section', { class: 'detail' }, empty('Kein Kontakt ausgewählt'));
    app.replaceChildren(h('section', { class: 'list' }, h('header', {}, h('h1', {}, 'Kontakte'), webButton(), accountButton(), iconButton('refresh', 'Aktualisieren', guard(() => this.load())), iconButton('plus', 'Neuer Kontakt', () => this.edit(null))), h('div', { class: 'search' }, icon('search'), this.search), this.box, h('footer', {}, this.count)), this.detail);
    pane(1);
    await this.load();
  },
  async load(select) {
    this.box.replaceChildren(spinner());
    const r = await Dav.contacts();
    this.book = r.book;
    this.all = r.cards.map(c => Vcard.read(c)).filter(c => !c.group).sort((a, b) => a.sort.localeCompare(b.sort, 'de'));
    MailView.contacts = null;
    this.draw();
    const c = this.all.find(x => x.item.url === (select || (this.current && this.current.item.url)));
    if (c) this.open(c); else { this.current = null; this.detail.replaceChildren(empty('Kein Kontakt ausgewählt')); pane(1); }
  },
  draw() {
    const q = this.search.value.trim().toLocaleLowerCase('de'), digits = q.replace(/\D/g, '');
    const list = q ? this.all.filter(c => [c.name, c.org, ...c.mails.map(m => m.value)].some(v => v.toLocaleLowerCase('de').includes(q)) || (digits.length > 2 && c.phones.some(p => p.value.replace(/\D/g, '').includes(digits)))) : this.all;
    let letter = ''; const out = [];
    for (const c of list) {
      const l = (c.sort.normalize('NFD')[0] || '#').toUpperCase(), g = /[A-Z]/.test(l) ? l : '#';
      if (g !== letter) out.push(h('div', { class: 'letter' }, letter = g));
      out.push(h('button', { type: 'button', class: 'person' + (c === this.current ? ' on' : ''), onclick: () => this.open(c) }, avatar(c.name, c.photo), h('span', {}, c.name)));
    }
    this.box.replaceChildren(...(out.length ? out : [empty(q ? 'Keine Treffer' : 'Keine Kontakte')]));
    this.count.textContent = `${list.length} Kontakte`;
  },
  open(c) {
    this.current = c; this.draw(); pane(2);
    const go = url => () => Native.call('open', { url }).catch(fail), row = (k, v) => h('div', { class: 'kv' }, h('span', {}, k), h('div', {}, v)), link = (t, fn) => h('button', { type: 'button', class: 'link', onclick: fn }, t);
    const names = { cell: 'Mobil', iphone: 'iPhone', home: 'Privat', work: 'Arbeit', main: 'Haupt', other: 'Andere', homepage: 'Webseite' }, label = (l, d) => names[l.toLowerCase()] || l || d;
    this.detail.replaceChildren(h('header', { class: 'tools' }, iconButton('back', 'Zurück', () => pane(1), { class: 'ib phone' }), h('i', { class: 'gap' }), h('button', { type: 'button', class: 'pill', onclick: () => this.edit(c) }, 'Bearbeiten')),
      h('div', { class: 'scroll card' }, h('div', { class: 'big' }, avatar(c.name, c.photo), h('h2', {}, c.name), c.org && c.org !== c.name ? h('p', { class: 'muted' }, c.org) : null),
        c.phones.map(p => row(label(p.label, 'Telefon'), link(p.value, go('tel:' + p.value.replace(/[^\d+*#]/g, ''))))),
        c.mails.map(m => row(label(m.label, 'E-Mail'), link(m.value, () => MailView.compose({ to: m.value })))),
        c.addresses.map(a => row(label(a.label, 'Adresse'), a.value)), c.urls.map(u => row(label(u.label, 'Webseite'), /^https?:/i.test(u.value) ? link(u.value, go(u.value)) : u.value)),
        c.bday ? row('Geburtstag', /^\d{4}-\d\d-\d\d$/.test(c.bday) ? new Date(c.bday + 'T12:00').toLocaleDateString('de', c.bday.startsWith('1604') ? { day: 'numeric', month: 'long' } : { dateStyle: 'long' }) : c.bday) : null, c.note ? row('Notizen', c.note) : null));
  },
  edit(c) {
    const f = { first: h('input', { value: c ? c.first : '' }), last: h('input', { value: c ? c.last : '' }), org: h('input', { value: c ? c.org : '' }), bday: h('input', { type: 'date', value: c ? c.bday : '' }), note: h('textarea', { rows: 3, value: c ? c.note : '' }) };
    const row = (l, x) => h('label', { class: 'line' }, l, x);
    const group = (label, type, items) => { const box = h('div'), list = []; const add = x => { const i = h('input', { type, value: x ? x.value : '', 'aria-label': label }); list.push({ raw: x && x.raw, i }); box.append(row(label, i)); }; items.forEach(add); add(); return { el: h('div', {}, box, h('button', { type: 'button', class: 'link', onclick: () => add() }, label + ' hinzufügen')), read: () => list.map(x => ({ raw: x.raw, value: x.i.value.trim() })) }; };
    const phones = group('Telefon', 'tel', c ? c.phones : []), mails = group('E-Mail', 'email', c ? c.mails : []);
    const close = dialog(c ? 'Kontakt bearbeiten' : 'Neuer Kontakt', h('div', { class: 'form' }, row('Vorname', f.first), row('Nachname', f.last), row('Firma', f.org), phones.el, mails.el, row('Geburtstag', f.bday), row('Notizen', f.note)), [
      ...(c ? [{ text: 'Löschen', kind: 'danger', run: async () => { if (!await confirmDialog('Kontakt löschen?', `„${c.name}“ wird auf allen deinen Geräten gelöscht.`, 'Löschen')) return false; await Dav.remove(c.item.url, c.item.etag); close(); this.current = null; toast('Kontakt gelöscht'); await this.load(); return false; } }] : []),
      { text: 'Abbrechen' }, { text: 'Sichern', kind: 'primary', run: async () => {
        const data = { first: f.first.value.trim(), last: f.last.value.trim(), org: f.org.value.trim(), bday: f.bday.value || (c && !/^\d{4}-\d\d-\d\d$/.test(c.bday) ? c.bday : ''), note: f.note.value.trim(), phones: phones.read(), mails: mails.read() };
        if (![data.first, data.last, data.org, ...data.mails.map(m => m.value)].some(Boolean)) throw new Error('Bitte gib einen Namen, eine Firma oder E-Mail an.');
        if (!c && !this.book) throw new Error('Kein Adressbuch gefunden.');
        const url = c ? c.item.url : new URL(crypto.randomUUID().toUpperCase() + '.vcf', this.book).href;
        await Dav.put(url, 'text/vcard', Vcard.write(data, c && c.item.data), c && c.item.etag);
        toast('Gesichert'); await this.load(url);
      } }]);
    f.first.focus();
  }
};
