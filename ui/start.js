'use strict';
const Views = { mail: MailView, calendar: CalendarView, contacts: ContactsView };
let active = null;
const start = guard(async () => {
  Setup.account = await Native.call('account');
  if (!Setup.account) return Setup.show();
  Setup.open = false;
  const name = location.hash.slice(1) in Views ? location.hash.slice(1) : 'mail';
  if (active && active.hide) active.hide();
  active = Views[name];
  document.body.className = 'view-' + name;
  await active.show(document.getElementById('app'));
});
// Zurueck-Taste auf Android: true = hier behandelt.
window.__back = () => {
  const d = [...document.querySelectorAll('dialog')].pop();
  if (d) { d.dispatchEvent(new Event('cancel', { cancelable: true })); return true; }
  if (Setup.open || !active) return false;
  const n = +document.body.dataset.pane;
  if (n > (active.root || 0)) { pane(n - 1); return true; }
  return false;
};
addEventListener('hashchange', start);
start();
