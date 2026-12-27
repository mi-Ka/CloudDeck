'use strict';
const ICONS = {
  star: 'M12 3l2.8 5.900 6.200.8-4.600 4.400 1.200 6.400L12 17.400 6.400 20.500l1.200-6.400L3 9.700l6.200-.8z', cart: 'M2 4h3l2.500 11h10.500l2.500-8H6M9 19.500h.01M16.500 19.500h.01', chat: 'M4 4h16v13h-9l-4 4v-4H4zM8 8.500h8M8 12.500h6', horn: 'M4 10v5h4l9 4V6l-9 4zM8 15l1.500 5.500h2.500L11 16.500M20 10v5', layers: 'M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5', sliders: 'M3 7h9M16 7h5M3 12h3M10 12h11M3 17h9M16 17h5M14 5v4M8 10v4M14 15v4',
  bin: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M4 3l16 18', bullets: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01', numbers: 'M10 6h11M10 12h11M10 18h11M3 4.500l1.500-1V9M3 14h3l-3 4h3', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1', plain: 'M5 5h12M11 5l-2 10M4 20h9M15 14l6 6M21 14l-6 6', flagged: 'M5 21V4h13l-3 4 3 4H5',
  gift: 'M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7c-6 0-6-5-3-5 2 0 3 3 3 5zM12 7c6 0 6-5 3-5-2 0-3 3-3 5z', phone: 'M5 3h4l2 5-2.5 2a12 12 0 0 0 5.5 5.500l2-2.5 5 2v4c0 1-1 2-2 2C11 21 3 13 3 5c0-1 1-2 2-2z', sort: 'M8 20V4M4 8l4-4 4 4M16 4v16M12 16l4 4 4-4', share: 'M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2', minus: 'M4 12h16',
  more: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12h.01M12 12h.01M16 12h.01', filter: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM7.5 9.5h9M9 12.5h6M10.5 15.5h3', select: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6',
  gear: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.600l2.1 2.100M16.3 16.300l2.1 2.100M5.6 18.400l2.1-2.100M16.3 7.700l2.1-2.1', sidebar: 'M3 5h18v14H3zM9 5v14', read: 'M3 10l9-6 9 6v10H3zM3 10l9 6 9-6',
  stack: 'M8 9h13v11H8zM8 9l6.5 6L21 9M6 17l-2-9 12-3M4 14L2 7l9-3',
  inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1.5 3h5L16 13h5', sent: 'M21 3L10 14M21 3l-7 18-4-7-7-4z', drafts: 'M6 3h8l4 4v14H6zM14 3v4h4', archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  junk: 'M3 4h18v4H3zM5 8v12h14V8M9.5 11.5l5 5M14.5 11.5l-5 5', trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6', folder: 'M3 6h6l2 2h10v11H3z',
  compose: 'M12 4H4v16h16v-8M9 15l1-4 9-9 3 3-9 9z', reply: 'M10 5L3 12l7 7v-4c6 0 9 2 11 5 0-7-4-12-11-12z', replyAll: 'M7 6l-5 6 5 6M12 5l-6 7 6 7v-4c5 0 8 2 10 5 0-7-4-12-10-12z', forward: 'M14 5l7 7-7 7v-4c-6 0-9 2-11 5 0-7 4-12 11-12z',
  flag: 'M5 21V4h13l-3 4 3 4H5', unread: 'M3 6h18v13H3zM3 7l9 7 9-7', back: 'M15 4l-8 8 8 8', next: 'M9 4l8 8-8 8', plus: 'M12 4v16M4 12h16', refresh: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5', close: 'M5 5l14 14M19 5L5 19',
  pin: 'M12 21c-5-6-7-8.500-7-12a7 7 0 0 1 14 0c0 3.500-2 6-7 12zM12 6.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2', bell: 'M6 17V11a6 6 0 0 1 12 0v6l1.500 2h-15zM10 21h4', cal: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4', repeat: 'M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3', copy: 'M8 8h12v13H8zM8 16H4V3h12v5', cut: 'M6.500 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM17.500 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM8 15.500L17 3M16 15.500L7 3', paste: 'M7 5H4v16h16V5h-3M8 3h8v4H8zM8 12h8M8 16h5', notes: 'M4 6h16M4 12h16M4 18h10', check: 'M5 12.500l5 5L19.500 7',
  clip: 'M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7', search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21', web: 'M14 4h6v6M20 4l-9 9M10 5H4v15h15v-6', user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-5 4-7 8-7s8 2 8 7'
};
// Baut DOM-Elemente; Texte werden immer als Text eingefuegt, nie als HTML.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false));
  return el;
}
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.classList.add('icon');
  p.setAttribute('d', ICONS[name]); s.append(p);
  return s;
}
const iconButton = (name, label, onclick, extra = {}) => h('button', { type: 'button', class: 'ib', title: label, 'aria-label': label, onclick, ...extra }, icon(name));
const Pref = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch { return d; } },
  set(k, v) { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); }
};
// Spaltenbreiten: gelten fuer Mail, Kalender und Kontakte gemeinsam; die Grenzen stehen im Stylesheet.
function columnWidths() { for (const k of ['side', 'list']) { const v = Pref.get('breite-' + k, 0); if (v) document.documentElement.style.setProperty('--w' + k, v + 'px'); else document.documentElement.style.removeProperty('--w' + k); } }
columnWidths(); addEventListener('storage', columnWidths);
function grip(k) {
  let from = null;
  const width = () => el.parentElement.getBoundingClientRect().width, draw = w => document.documentElement.style.setProperty('--w' + k, Math.round(w) + 'px');
  const keep = () => { Pref.set('breite-' + k, Math.round(width())); columnWidths(); }, reset = () => { Pref.set('breite-' + k, null); columnWidths(); };
  const el = h('div', { class: 'grip grip-' + k, role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Spaltenbreite', title: 'Ziehen ändert die Breite, Doppelklick setzt sie zurück',
    onpointerdown: e => { if (e.button) return; e.preventDefault(); el.setPointerCapture(e.pointerId); from = { x: e.clientX, w: width() }; },
    onpointermove: e => { if (from) draw(from.w + e.clientX - from.x); },
    onpointerup: e => { if (from && e.clientX !== from.x) keep(); from = null; }, onpointercancel: () => { from = null; columnWidths(); }, ondblclick: reset,
    onkeydown: e => { const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key]; if (d) { e.preventDefault(); draw(width() + d); keep(); } } });
  return el;
}
let toastTimer;
function toast(text, bad) {
  const t = document.getElementById('toast');
  t.textContent = text; t.className = 'show' + (bad ? ' bad' : '');
  // Ueber offene Dialoge legen; aeltere WebViews kennen das nicht.
  if (t.showPopover) { t.popover = 'manual'; if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, bad ? 7000 : 3000);
}
function fail(e) {
  console.error(e);
  toast(e.message || String(e), true);
  if (e.login) Setup.show(e.message);
}
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { fail(e); } };
// Touch-Geraete haben weder Rechtsklick noch Strg: dort gibt es "Auswaehlen" und langes Druecken.
const touch = () => matchMedia('(pointer:coarse)').matches;
function longPress(el, run) {
  let timer, fired = false;
  const stop = () => clearTimeout(timer);
  el.addEventListener('touchstart', e => { fired = false; stop(); if (e.touches.length === 1) { const { clientX: x, clientY: y } = e.touches[0]; timer = setTimeout(() => { fired = true; if (!document.querySelector('.menu,dialog')) run(x, y, e.target); }, 600); } }, { passive: true });
  el.addEventListener('touchmove', stop, { passive: true }); el.addEventListener('touchcancel', stop);
  el.addEventListener('touchend', e => { stop(); if (fired) e.preventDefault(); });
}
// Tablet hochkant: Seitenleiste liegt ueber der Liste und schliesst nach der Wahl.
const closeDrawer = () => { const on = document.body.classList.contains('showside'); document.body.classList.remove('showside'); return on; };
addEventListener('pointerdown', e => { if (document.body.classList.contains('showside') && !e.target.closest('.side,.menu,dialog,.ib.back')) closeDrawer(); });
const pane = n => { if (n) closeDrawer(); document.body.dataset.pane = n; };
const spinner = () => h('div', { class: 'empty' }, h('div', { class: 'spin', role: 'progressbar', 'aria-label': 'Lädt' }));
const empty = text => h('div', { class: 'empty' }, text);
const initials = s => (s.match(/[\p{L}\p{N}]+/gu) || ['?']).filter((_, i, a) => i === 0 || i === a.length - 1).map(w => w[0]).join('').toUpperCase();
const avatar = (name, photo) => photo ? h('img', { class: 'avatar', src: photo, alt: '' }) : h('div', { class: 'avatar', 'aria-hidden': 'true' }, initials(name));

// bar: Kopfzeile wie bei Apple mit Kreuz links und Haken rechts statt einer Knopfreihe unten.
function dialog(title, body, buttons, onclose, bar) {
  const d = h('dialog', { class: 'sheet' + (bar ? ' bar' : '') });
  const close = () => { d.close(); d.remove(); body.dispatchEvent(new Event('closed')); };
  const make = b => h('button', { type: 'button', class: (b.kind || '') + (bar ? ' ib' : ''), title: bar ? b.text : null, 'aria-label': bar ? b.text : null, onclick: guard(async e => {
    e.currentTarget.disabled = true; const btn = e.currentTarget;
    try { if (!b.run || await b.run() !== false) close(); } finally { btn.disabled = false; }
  }) }, bar ? icon(b.kind === 'primary' ? 'check' : 'close') : b.text);
  if (bar) d.append(h('div', { class: 'barhead' }, buttons.length > 1 ? make(buttons[0]) : h('i'), h('h2', {}, title), make(buttons[buttons.length - 1])), body);
  else d.append(h('h2', {}, title), body, h('div', { class: 'actions' }, buttons.map(make)));
  d.addEventListener('cancel', e => { e.preventDefault(); if (!onclose || onclose() !== false) close(); });
  document.body.append(d); d.showModal();
  return close;
}
// Kontextmenue an einer Bildschirmposition. items: {icon, text, run, danger} oder null als Trennlinie.
function closeMenu() { const m = document.querySelector('.menu'); if (m) m.close(); return !!m; }
// Eine Liste statt eines Eintrags wird zu einer Reihe von Symbolen; Beruehrungen in "keep" schliessen das Menue nicht.
function openMenu(x, y, items, title, keep) {
  closeMenu(); openMenu.at = [x, y];
  const before = document.activeElement;
  const list = items.filter((it, i, a) => it || (i && a[i - 1] && a.slice(i).some(Boolean)));
  const m = h('div', { class: 'menu', role: 'menu', 'aria-label': title || 'Aktionen' }, title && h('b', {}, title), list.map(it => Array.isArray(it) ? h('div', { class: 'quick' }, it.map(q => h('button', { type: 'button', role: 'menuitem', title: q.text, 'aria-label': q.text, onclick: () => { m.close(); guard(q.run)(); } }, icon(q.icon)))) : it
    ? h('button', { type: 'button', role: 'menuitem', class: it.danger ? 'danger' : '', onclick: () => { m.close(); guard(it.run)(); } }, icon(it.icon), h('span', {}, it.text)) : h('hr', {})));
  const outside = e => { if (!m.contains(e.target) && !(keep && keep.contains(e.target))) m.close(); }, stop = new AbortController(), on = { signal: stop.signal, capture: true };
  m.close = () => { stop.abort(); m.remove(); if (before && before.isConnected) before.focus({ preventScroll: true }); };
  document.body.append(m);
  m.style.left = Math.max(6, Math.min(x, innerWidth - m.offsetWidth - 6)) + 'px';
  m.style.top = Math.max(6, Math.min(y, innerHeight - m.offsetHeight - 6)) + 'px';
  addEventListener('pointerdown', outside, on); addEventListener('wheel', outside, on); addEventListener('resize', () => m.close(), on); addEventListener('blur', e => { if (e.target === window) m.close(); }, on);
  m.addEventListener('contextmenu', e => e.preventDefault());
  m.addEventListener('keydown', e => {
    const b = [...m.querySelectorAll('button')], i = b.indexOf(document.activeElement), go = { ArrowDown: i + 1, ArrowUp: i < 0 ? b.length - 1 : i - 1, Home: 0, End: b.length - 1 }[e.key];
    if (e.key === 'Escape' || e.key === 'Tab') m.close(); else if (go === undefined) return; else b[(go + b.length) % b.length].focus();
    e.preventDefault(); e.stopPropagation();
  });
  m.tabIndex = -1; m.focus({ preventScroll: true });
}
const menuBelow = (el, items, title) => { const r = el.getBoundingClientRect(); openMenu(r.left, r.bottom + 4, items, title); };
function askText(title, label, value, yes, run) {
  const input = h('input', { type: 'text', value, 'aria-label': label, placeholder: label, class: 'field' });
  dialog(title, input, [{ text: 'Abbrechen' }, { text: yes, kind: 'primary', run: () => { const v = input.value.trim(); if (!v) throw new Error('Bitte gib einen Namen ein.'); return run(v); } }]);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.closest('dialog').querySelector('.primary').click(); } });
  input.focus(); input.select();
}
const confirmDialog = (title, text, yes) => new Promise(done => dialog(title, h('p', {}, text), [
  { text: 'Abbrechen', run: () => { done(false); } }, { text: yes, kind: 'danger', run: () => { done(true); } }], () => { done(false); }));

const Setup = {
  open: false,
  show(message) {
    if (this.open) return;
    this.open = true;
    const old = Setup.account || {};
    const f = {
      id: h('input', { type: 'email', required: true, autocomplete: 'username', value: old.appleId || '', placeholder: 'name@beispiel.de' }),
      mail: h('input', { type: 'email', required: true, value: old.mail || '', placeholder: 'name@icloud.com' }),
      name: h('input', { type: 'text', value: old.name || '', placeholder: 'So sehen dich Empfänger' }),
      pass: h('input', { type: 'password', required: true, autocomplete: 'off', placeholder: 'xxxx-xxxx-xxxx-xxxx' })
    };
    const error = h('p', { class: 'error', role: 'alert' }, message || ''), button = h('button', { class: 'primary', type: 'submit' }, 'Verbinden');
    f.id.addEventListener('change', () => { if (!f.mail.value && /@(icloud|me|mac)\.com$/i.test(f.id.value)) f.mail.value = f.id.value; });
    const field = (label, input, hint) => h('label', {}, label, input, hint && h('small', {}, hint));
    pane(1);
    document.getElementById('app').replaceChildren(h('form', { class: 'setup', onsubmit: async e => {
      e.preventDefault(); error.textContent = ''; button.disabled = true; button.textContent = 'Verbinde …';
      try {
        let pw = f.pass.value.trim();
        if (/^[a-z]{16}$/i.test(pw)) pw = pw.match(/.{4}/g).join('-');
        await Native.call('login', { appleId: f.id.value.trim(), mail: f.mail.value.trim(), name: f.name.value.trim(), password: pw });
        Dav.homes = {};
        try { await Dav.home('cal'); } catch (x) {
          if (x.login) { await Native.call('logout'); throw new Error('Mail funktioniert, aber der Apple Account wurde für Kalender und Kontakte abgelehnt. Bitte prüfe das erste Feld.'); }
          toast(x.message, true);
        }
        location.reload();
      } catch (x) { error.textContent = x.message; button.disabled = false; button.textContent = 'Verbinden'; }
    } },
      h('h1', {}, 'Mail, Kalender und Kontakte'),
      h('p', {}, 'Einmal mit einem App-Passwort verbinden. Danach fragt die App nicht mehr, solange du das App-Passwort nicht widerrufst und dein Apple-Passwort nicht änderst.'),
      h('ol', {}, h('li', {}, 'Öffne ', h('button', { type: 'button', class: 'link', onclick: () => Native.call('open', { url: 'https://account.apple.com/account/manage' }) }, 'account.apple.com'), ' und melde dich an.'),
        h('li', {}, 'Wähle „Anmeldung und Sicherheit“, dann „App-spezifische Passwörter“.'), h('li', {}, 'Erstelle eines mit dem Namen „CloudDeck“ und füge es unten ein.')),
      field('Apple Account', f.id, 'Die Adresse, mit der du dich bei Apple anmeldest'), field('iCloud-Mail-Adresse', f.mail, 'Endet auf icloud.com, me.com oder mac.com'),
      field('Dein Name', f.name), field('App-Passwort', f.pass, 'Nicht dein normales Apple-Passwort. Es wird verschlüsselt auf diesem Gerät gespeichert.'),
      error, button,
      onlineShown() && h('button', { type: 'button', class: 'link', onclick: () => Native.call('web', { service: location.hash.slice(1) }) }, 'Stattdessen iCloud.com verwenden')));
  },
  async signOut() {
    if (!await confirmDialog('App-Passwort entfernen?', 'Mail, Kalender und Kontakte werden auf diesem Gerät getrennt. Deine Daten in iCloud bleiben unverändert.', 'Entfernen')) return;
    await Native.call('logout'); Setup.account = null; Pref.set('mail-vip', null); Pref.set('mail-absender', null); location.reload();
  },
  async settings() {
    let push = await Native.call('push');
    const change = args => guard(async e => { try { push = await Native.call('push', args(e.currentTarget)); } finally { draw(); } });
    const toggle = (text, on, key) => h('label', { class: 'line' }, h('span', {}, text), h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: on, onchange: change(b => ({ [key]: b.checked })) }));
    const box = h('div', { class: 'settings' });
    const people = (key, title, hint, text) => {
      const all = Pref.get(key, {}), list = Object.entries(all);
      return [h('h3', {}, title), list.length ? list.map(([mail, v]) => h('div', { class: 'line' }, h('span', {}, text(mail, v)), iconButton('close', 'Entfernen: ' + mail, () => { delete all[mail]; Pref.set(key, all); draw(); if (active === MailView) MailView.sendersChanged(); }))) : h('p', { class: 'muted' }, hint)];
    };
    const draw = () => box.replaceChildren(...[
      h('h3', {}, 'Konto'), h('div', { class: 'line' }, h('span', {}, this.account.mail), h('button', { type: 'button', class: 'link danger', onclick: () => this.signOut() }, 'Konto trennen …')),
      h('h3', {}, 'Mitteilungen'), toggle('Neue E-Mails mit Vorschau melden', push.on, 'on'), push.on && push.lock !== undefined ? toggle('Auch auf dem Sperrbildschirm', push.lock, 'lock') : [],
      push.count !== undefined ? toggle('Zahl der ungelesenen Mails dauerhaft in der Statusleiste', push.count, 'count') : [],
      push.count && push.hint === false ? h('div', { class: 'line' }, h('span', {}, 'Android blendet die Zahl aus. Erlaube „Dauerhinweis“.'), h('button', { type: 'button', class: 'link', onclick: change(() => ({ hint: true })) }, 'Erlauben …')) : [],
      push.on && push.allowed === false ? h('div', { class: 'line' }, h('span', {}, 'Android blockiert die Meldungen von CloudDeck. Erlaube „Eingehende E-Mails mit Vorschau“.'), h('button', { type: 'button', class: 'link', onclick: change(() => ({ allow: true })) }, 'Erlauben …')) : [],
      push.on && push.live !== undefined ? h('p', { class: 'muted' }, (push.live ? 'Wartet im Hintergrund auf neue Mails.' : 'Der Hintergrunddienst läuft gerade nicht.') + (push.checked ? ' Zuletzt geprüft: ' + new Date(push.checked).toLocaleString('de', { dateStyle: 'short', timeStyle: 'short' }) + '.' : ' Noch nicht geprüft.') + (push.error ? ' Letzter Fehler: ' + push.error + '.' : '')) : [],
      push.report ? h('div', { class: 'line' }, h('span', {}, push.crashed ? 'CloudDeck wurde wegen eines Fehlers beendet.' : 'Protokoll, falls Meldungen ausbleiben'), h('button', { type: 'button', class: 'link', onclick: () => dialog('Bericht', h('pre', { class: 'report' }, push.report), [{ text: 'Schließen' }, { text: 'Kopieren', kind: 'primary', run: async () => { await Native.call('push', { copy: true }); toast('Kopiert'); } }]) }, 'Bericht …')) : [],
      push.on && push.count !== undefined ? h('div', { class: 'line' }, h('span', {}, 'Testmeldung anzeigen'), h('button', { type: 'button', class: 'link', onclick: change(() => ({ test: true })) }, 'Senden')) : [],
      push.on && push.battery === false ? h('div', { class: 'line' }, h('span', {}, 'Meldungen können sich verspäten, weil Android den Akkuverbrauch begrenzt.'), h('button', { type: 'button', class: 'link', onclick: change(() => ({ battery: true })) }, 'Aufheben')) : [],
      push.on && push.hint && !push.count ? h('div', { class: 'line' }, h('span', {}, 'Dauerhinweis „Wartet auf neue E-Mails“. Android verlangt ihn, du kannst ihn aber in den Android-Einstellungen ausschalten.'), h('button', { type: 'button', class: 'link', onclick: change(() => ({ hint: true })) }, 'Ausschalten …')) : [],
      people('mail-vip', 'VIP', 'Noch niemand. Rechtsklick oder langes Drücken auf eine Mail fügt den Absender hinzu.', (mail, name) => name && name !== mail ? `${name} (${mail})` : mail),
      people('mail-absender', 'Eigene Zuordnung zu Kategorien', 'Noch keine. Rechtsklick oder langes Drücken auf eine Mail, dann „Absender kategorisieren“.', (mail, cat) => `${mail}: ${CATS[cat][1]}`),
      h('h3', {}, 'Ansicht'), h('label', { class: 'line' }, h('span', {}, 'Bilder in E-Mails automatisch laden'), h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: Pref.get('mail-bilder', true), onchange: e => Pref.set('mail-bilder', e.currentTarget.checked) })), h('p', { class: 'muted' }, 'Absender können dadurch erkennen, dass du ihre Mail geöffnet hast. Im Spam-Ordner bleiben Bilder immer blockiert.'), h('div', { class: 'line' }, h('span', {}, 'Spaltenbreiten'), h('button', { type: 'button', class: 'link', onclick: () => { Pref.set('breite-side', null); Pref.set('breite-list', null); columnWidths(); toast('Spaltenbreiten zurückgesetzt'); } }, 'Zurücksetzen')),
      h('p', { class: 'muted' }, 'VIP, Kategorien und Breiten gelten nur auf diesem Gerät.')].flat(Infinity));
    draw(); dialog('Einstellungen', box, [{ text: 'Fertig', kind: 'primary' }]);
  }
};
// Orte zeigt auf dem Handy die Karten-App des Geraets, unter Windows Apples Karten im CloudDeck-Fenster. Ohne API:
// Der Ort geht erst beim Antippen hinaus, und nur an den Kartendienst.
const Maps = {
  link: text => (text.match(/https?:\/\/[^\s<>"]+/i) || [''])[0],
  // iCloud schreibt oft „Name\nStrasse, PLZ Ort“; steht der Name schon in der Anschrift, faellt er weg.
  query(text) { const l = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean); if (l.length > 1 && l.slice(1).join(' ').toLowerCase().includes(l[0].toLowerCase())) l.shift(); return l.join(', '); },
  label(text) { return this.link(text) ? 'Link öffnen' : 'In Karten öffnen'; },
  open(text) { const url = this.link(text); return url ? Native.call('open', { url }) : Native.call('map', { query: this.query(text) }); }
};
// Auf dem Handy sind die Seiten mit iCloud-Anmeldung ausgeblendet, solange „Mehr“ > „iCloud-Dienste mit Anmeldung“ aus ist.
const onlineShown = () => !window.CloudDeck || !CloudDeck.online || CloudDeck.online();
const viewMenu = (reload, more = () => []) => iconButton('gear', 'Menü', e => menuBelow(e.currentTarget, [{ icon: 'refresh', text: 'Aktualisieren', run: reload },
  { icon: 'sliders', text: 'Einstellungen', run: () => Setup.settings() }, null, ...more(), ...(onlineShown() ? [null, { icon: 'web', text: 'Auf iCloud.com öffnen', run: () => Native.call('web', { service: location.hash.slice(1) || 'mail' }) }] : [])]));
const sideToggle = extra => iconButton('sidebar', 'Seitenleiste ein- oder ausblenden', () => document.body.classList.toggle(matchMedia('(max-width:1000px)').matches ? 'showside' : 'noside'), { class: 'ib ' + extra });
