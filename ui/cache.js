'use strict';
// Zuletzt gesehener Stand auf diesem Geraet: Ansichten erscheinen sofort und werden danach mit iCloud abgeglichen.
// Die native App legt ihn verschluesselt ab und loescht ihn beim Trennen des Kontos. Bewusst nicht IndexedDB: Mit mehreren
// Ansichten zugleich blieb dort unter Windows der Speicherdienst des Browsers stehen und riss alle Ansichten mit.
const Cache = {
  last: new Map(),
  mail: () => Setup.account && Setup.account.mail,
  async get(key) {
    const mail = this.mail(); if (!mail) return;
    try { const text = await Native.call('stand', { mail, key }); if (text) { this.last.set(key, text); return JSON.parse(text); } } catch (e) { console.warn('Speicher', e); }
  },
  async set(key, value) {
    const mail = this.mail(), text = JSON.stringify(value); if (!mail || this.last.get(key) === text) return;
    this.last.set(key, text);
    try { await Native.call('stand', { mail, key, text }); } catch (e) { this.last.delete(key); console.warn('Speicher', e); }
  }
};
// Adressbuch: gemeinsam fuer Kontakte, Geburtstage und die Vorschlaege beim Schreiben.
const Book = {
  data: null, parsed: new WeakMap(), loading: null, syncing: null,
  load() { return this.loading = this.loading || Cache.get('adressbuch').then(d => this.data = this.data || d || null); },
  // Liefert true, wenn sich etwas geaendert hat. full: auch pruefen, wenn iCloud keine Aenderung nennt.
  sync(full) {
    if (this.syncing && !full) return this.syncing;
    const run = (this.syncing || Promise.resolve()).catch(() => {}).then(async () => {
      await this.load();
      const next = await Dav.contacts(this.data, full);
      if (next === this.data) return false;
      this.data = next; Cache.set('adressbuch', next); return true;
    });
    const mine = this.syncing = run.finally(() => { if (this.syncing === mine) this.syncing = null; });
    return mine;
  },
  read(item) { let c = this.parsed.get(item); if (!c) this.parsed.set(item, c = Vcard.read(item)); return c; },
  births() { return this.data ? this.data.cards.filter(i => /^(?:[\w-]+\.)?BDAY[;:]/im.test(i.data)).map(i => this.read(i)).filter(c => !c.group).map(c => ({ name: c.name, ...Vcard.birth(c) })).filter(b => b.d) : null; },
  addresses() { return this.data ? this.data.cards.filter(i => /^(?:[\w-]+\.)?ADR[;:]/im.test(i.data)).map(i => this.read(i)).flatMap(c => c.addresses.filter(a => a.value).map(a => ({ name: c.name, value: a.value.replace(/\n/g, ', ') }))) : []; },
  async mails() {
    await this.load(); if (!this.data) await this.sync(); else this.sync().catch(e => console.warn(e.message));
    return this.data.cards.map(i => this.read(i)).flatMap(c => c.mails.map(m => `"${c.name.replace(/"/g, '')}" <${m.value}>`));
  }
};
