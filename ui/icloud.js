// Laeuft auf der Startseite von iCloud.com, nicht in der eigenen Oberflaeche. Merkt sich, welche Mail oder welcher Knopf zum Erstellen dort
// zuletzt angeklickt wurde: iCloud nennt beides nicht in der Adresse. Jeder andere Klick vergisst es wieder.
// CloudDeck holt es per __cloudDeckPick() ab: 'create', die Mail als JSON oder ''.
(() => {
  if (window.__cloudDeckPick || !/^(www\.)?icloud\.com(\.cn)?$/.test(location.hostname)) return;
  let last = null;
  const text = (row, name) => { const e = row.querySelector(name); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  const read = row => ({ from: text(row, '.from-text'), subject: text(row, '.second-line-text'), time: text(row, '.time-text') });
  // Plus auf einer Kachel, Plus-Menue in der Kopfleiste, leere Kachel.
  const CREATE = '.primary-action,.creation-menu,.empty-home-tile-create-action';
  const note = e => {
    const path = e.composedPath().filter(x => x instanceof Element), row = path.find(x => x.matches('.mail-row')); last = null;
    if (path.some(x => x.matches(CREATE))) { last = { create: true, at: Date.now() }; return; }
    if (!row) return;
    const mail = read(row), all = [...document.querySelectorAll('.mail-row')], same = r => JSON.stringify(read(r)) === JSON.stringify(mail);
    if (mail.from || mail.subject) last = { ...mail, skip: all.slice(0, all.indexOf(row)).filter(same).length, at: Date.now() };
  };
  for (const type of ['pointerdown', 'pointerup', 'click']) addEventListener(type, note, true); // Menues reagieren teils schon vor dem Klick
  addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') note(e); }, true);
  window.__cloudDeckPick = () => {
    const m = last; last = null; if (!m || Date.now() - m.at > 15000) return '';
    return m.create ? 'create' : JSON.stringify({ from: m.from.slice(0, 300), subject: m.subject.slice(0, 1000), time: m.time.slice(0, 40), skip: m.skip });
  };
})();
