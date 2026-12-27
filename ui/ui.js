'use strict';
const ICONS = {
  inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1.5 3h5L16 13h5', sent: 'M21 3L10 14M21 3l-7 18-4-7-7-4z', drafts: 'M6 3h8l4 4v14H6zM14 3v4h4', archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  junk: 'M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 8v5M12 16v.5', trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6', folder: 'M3 6h6l2 2h10v11H3z',
  compose: 'M12 4H4v16h16v-8M9 15l1-4 9-9 3 3-9 9z', reply: 'M10 5L3 12l7 7v-4c6 0 9 2 11 5 0-7-4-12-11-12z', replyAll: 'M7 6l-5 6 5 6M12 5l-6 7 6 7v-4c5 0 8 2 10 5 0-7-4-12-10-12z', forward: 'M14 5l7 7-7 7v-4c-6 0-9 2-11 5 0-7 4-12 11-12z',
  flag: 'M5 21V4h13l-3 4 3 4H5', unread: 'M3 6h18v13H3zM3 7l9 7 9-7', back: 'M15 4l-8 8 8 8', next: 'M9 4l8 8-8 8', plus: 'M12 4v16M4 12h16', refresh: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5', close: 'M5 5l14 14M19 5L5 19',
  clip: 'M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.500 8.500a2 2 0 0 1-3-3L14 7', search: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.500 15.500L21 21', web: 'M14 4h6v6M20 4l-9 9M10 5H4v15h15v-6', user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-5 4-7 8-7s8 2 8 7'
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
let toastTimer;
function toast(text, bad) {
  const t = document.getElementById('toast');
  t.textContent = text; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, bad ? 7000 : 3000);
}
function fail(e) {
  console.error(e);
  toast(e.message || String(e), true);
  if (e.login) Setup.show(e.message);
}
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { fail(e); } };
const pane = n => { document.body.dataset.pane = n; };
const spinner = () => h('div', { class: 'empty' }, h('div', { class: 'spin', role: 'progressbar', 'aria-label': 'Lädt' }));
const empty = text => h('div', { class: 'empty' }, text);
const initials = s => (s.match(/[\p{L}\p{N}]+/gu) || ['?']).filter((_, i, a) => i === 0 || i === a.length - 1).map(w => w[0]).join('').toUpperCase();
const avatar = (name, photo) => photo ? h('img', { class: 'avatar', src: photo, alt: '' }) : h('div', { class: 'avatar', 'aria-hidden': 'true' }, initials(name));
const webButton = () => iconButton('web', 'Auf iCloud.com öffnen', () => Native.call('web', { service: location.hash.slice(1) }));

function dialog(title, body, buttons, onclose) {
  const d = h('dialog', { class: 'sheet' });
  const close = () => { d.close(); d.remove(); };
  d.append(h('h2', {}, title), body, h('div', { class: 'actions' }, buttons.map(b => h('button', { type: 'button', class: b.kind || '', onclick: guard(async e => {
    e.currentTarget.disabled = true; const btn = e.currentTarget;
    try { if (!b.run || await b.run() !== false) close(); } finally { btn.disabled = false; }
  }) }, b.text))));
  d.addEventListener('cancel', e => { e.preventDefault(); if (!onclose || onclose() !== false) close(); });
  document.body.append(d); d.showModal();
  return close;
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
      h('button', { type: 'button', class: 'link', onclick: () => Native.call('web', { service: location.hash.slice(1) }) }, 'Stattdessen iCloud.com verwenden')));
  },
  async signOut() {
    if (!await confirmDialog('App-Passwort entfernen?', 'Mail, Kalender und Kontakte werden auf diesem Gerät getrennt. Deine Daten in iCloud bleiben unverändert.', 'Entfernen')) return;
    await Native.call('logout'); location.reload();
  }
};
const accountButton = () => iconButton('user', 'Konto', guard(() => Setup.signOut()));
