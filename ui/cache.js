'use strict';
// Zuletzt gesehener Stand auf diesem Geraet: Ansichten erscheinen sofort und werden danach mit iCloud abgeglichen.
// Liegt im privaten Speicher der App und wird beim Trennen des Kontos geloescht. Ohne Speicher laeuft alles wie sonst, nur langsamer.
const Cache = {
  db: null,
  open() {
    return this.db = this.db || new Promise((done, bad) => {
      const r = indexedDB.open('clouddeck', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('stand');
      r.onsuccess = () => done(r.result); r.onerror = () => bad(r.error);
    });
  },
  async use(mode, fn) {
    const t = (await this.open()).transaction('stand', mode), r = fn(t.objectStore('stand'));
    return new Promise((done, bad) => { t.oncomplete = () => done(r.result); t.onerror = t.onabort = () => bad(t.error); });
  },
  // Antwortet der Speicher nicht, geht es nach kurzer Zeit ohne ihn weiter.
  soon: p => Promise.race([p, new Promise((_, bad) => setTimeout(() => bad(new Error('Speicher antwortet nicht')), 2000))]),
  key: k => Setup.account && Setup.account.mail + '|' + k,
  async get(k) { try { return this.key(k) ? await this.soon(this.use('readonly', s => s.get(this.key(k)))) : undefined; } catch (e) { console.warn('Speicher', e); } },
  async set(k, v) { try { if (this.key(k)) await this.use('readwrite', s => s.put(v, this.key(k))); } catch (e) { console.warn('Speicher', e); } },
  async clear() { try { await this.soon(this.use('readwrite', s => s.clear())); } catch (e) { console.warn('Speicher', e); } }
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
  async mails() {
    await this.load(); if (!this.data) await this.sync(); else this.sync().catch(e => console.warn(e.message));
    return this.data.cards.map(i => this.read(i)).flatMap(c => c.mails.map(m => `"${c.name.replace(/"/g, '')}" <${m.value}>`));
  }
};
