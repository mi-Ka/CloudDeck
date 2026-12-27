'use strict';
const Views = { mail: MailView, calendar: CalendarView, contacts: ContactsView };
// Jede Ansicht behaelt ihren Platz im Dokument: Beim Wechsel ist sie sofort da, samt Rollstand und offener Mail.
const hosts = {};
let active = null, warmed = false, settled = false;
const start = guard(async () => {
  Setup.account = Setup.account || await Native.call('account');
  if (!Setup.account) return Setup.show();
  Setup.open = false; settled = false;
  const name = location.hash.slice(1) in Views ? location.hash.slice(1) : 'mail';
  if (active) { active.pane = +document.body.dataset.pane; active.hide(); }
  active = Views[name];
  document.body.className = 'view-' + name + (document.body.classList.contains('noside') ? ' noside' : '');
  const app = document.getElementById('app'), old = hosts[name] && hosts[name].isConnected;
  if (!old) { app.querySelector('.setup')?.remove(); app.append(hosts[name] = h('div', { class: 'host' })); }
  for (const k in hosts) hosts[k].hidden = k !== name;
  const mine = active, ready = old ? (pane(active.pane || 1), /* nie in der Seitenleiste landen */ active.resume()) : active.show(hosts[name]);
  if (name === 'mail') { settled = true; createWanted().catch(fail); } // schreiben geht, bevor die Liste da ist
  await ready;
  if (name !== 'mail' && active === mine) { settled = true; await createWanted(); }
  if (!warmed && name === 'mail') { warmed = true; setTimeout(() => warm().catch(e => console.warn(e.message)), 1500); }
});
// Auf der iCloud-Startseite wurde „Neue E-Mail“ oder „Neues Ereignis“ angeklickt.
async function createWanted() {
  const name = location.hash.slice(1) in Views ? location.hash.slice(1) : 'mail', view = active;
  if (!settled || view !== Views[name] || !await Native.call('create', { view: name }) || view !== active) return;
  closeMenu(); if (document.querySelector('dialog')) return; // dort wird schon etwas geschrieben
  if (view === MailView) view.compose({}); else if (view === CalendarView) view.edit(null, new Date()); else view.edit(null);
}
window.__create = guard(createWanted);
// Kalender und Kontakte einmal im Hintergrund holen, damit schon das erste Oeffnen schnell geht.
async function warm() {
  await Book.sync();
  if (hosts.calendar) return;
  const v = CalendarView, [cals, months] = await Promise.all([Dav.calendars(), Cache.get('termine')]);
  if (hosts.calendar) return;
  v.cals = cals; v.months = new Map(months || []); Cache.set('kalender', cals);
  await v.fetchMonth(v.key(), ...v.range('month').slice(0, 2));
}
document.addEventListener('visibilitychange', () => { if (document.hidden && active === MailView) MailView.keep(); });
// Benachrichtigung angetippt, waehrend die Oberflaeche schon laeuft.
window.__openMail = guard(async () => { if (active === MailView && MailView.ready) if (await MailView.openWanted()) await MailView.load(true); });
// Zurueck-Taste auf Android: true = hier behandelt.
window.__back = () => {
  if (closeMenu()) return true;
  if (closeDrawer()) return true;
  const d = [...document.querySelectorAll('dialog')].pop();
  if (d) { d.dispatchEvent(new Event('cancel', { cancelable: true })); return true; }
  if (Setup.open || !active) return false;
  if (active.back && active.back()) return true;
  const n = +document.body.dataset.pane;
  if (innerWidth <= 640 && n !== 1) { pane(1); return true; } // aus der Mail wie aus der Seitenleiste zur Hauptansicht
  return false;
};
addEventListener('hashchange', start);
start();
