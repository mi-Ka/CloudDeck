// Laeuft auf der Startseite von iCloud.com, nicht in der eigenen Oberflaeche. Merkt sich, welche Mail dort zuletzt angeklickt wurde:
// iCloud nennt sie nicht in der Adresse. Jeder andere Klick vergisst sie wieder. Abgeholt wird sie von CloudDeck per __cloudDeckMail().
(() => {
  if (window.__cloudDeckMail || !/^(www\.)?icloud\.com(\.cn)?$/.test(location.hostname)) return;
  let last = null;
  const text = (row, name) => { const e = row.querySelector(name); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  const read = row => ({ from: text(row, '.from-text'), subject: text(row, '.second-line-text'), time: text(row, '.time-text') });
  const note = e => {
    const row = e.target instanceof Element && e.target.closest('.mail-row'); last = null; if (!row) return;
    const mail = read(row), all = [...document.querySelectorAll('.mail-row')], same = r => JSON.stringify(read(r)) === JSON.stringify(mail);
    if (mail.from || mail.subject) last = { ...mail, skip: all.slice(0, all.indexOf(row)).filter(same).length, at: Date.now() };
  };
  addEventListener('click', note, true);
  addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') note(e); }, true);
  window.__cloudDeckMail = () => { const m = last; last = null; return m && Date.now() - m.at < 15000 ? JSON.stringify({ from: m.from.slice(0, 300), subject: m.subject.slice(0, 1000), time: m.time.slice(0, 40), skip: m.skip }) : ''; };
})();
