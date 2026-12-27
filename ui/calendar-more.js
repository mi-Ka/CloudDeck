'use strict';
// Was die Kalender-App auf dem Mac zusaetzlich kann: Feiertage, Jahresansicht, kleiner Monatskalender, Suche,
// Blaettern mit Mausrad, Trackpad und Finger, Tastenkuerzel.
const HOLIDAYS = { url: 'feiertage', name: 'Feiertage', color: '#af52de', writable: false, star: true };
// Gesetzliche Feiertage in Deutschland, auf dem Geraet berechnet. Regionale tragen die Laender in den Notizen.
const Holidays = {
  years: new Map(),
  easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = b >> 2, e = b % 4, g = Math.floor((8 * b + 13) / 25), i = (19 * a + b - d - g + 15) % 30, k = c >> 2, l = (32 + 2 * e + 2 * k - i - c % 4) % 7, m = Math.floor((a + 11 * i + 22 * l) / 451), n = i + l - 7 * m + 114;
    return new Date(y, Math.floor(n / 31) - 1, n % 31 + 1);
  },
  of(y) {
    if (this.years.has(y)) return this.years.get(y);
    const E = this.easter(y), day = n => new Date(y, E.getMonth(), E.getDate() + n), on = (m, d) => new Date(y, m - 1, d), nov = on(11, 22);
    const list = [[on(1, 1), 'Neujahr'], [on(1, 6), 'Heilige Drei Könige', 'Baden-Württemberg, Bayern, Sachsen-Anhalt'], [on(3, 8), 'Internationaler Frauentag', 'Berlin, Mecklenburg-Vorpommern'], [day(-2), 'Karfreitag'], [day(0), 'Ostersonntag', 'Brandenburg'], [day(1), 'Ostermontag'], [on(5, 1), 'Tag der Arbeit'], [day(39), 'Christi Himmelfahrt'], [day(49), 'Pfingstsonntag', 'Brandenburg'], [day(50), 'Pfingstmontag'],
      [day(60), 'Fronleichnam', 'Baden-Württemberg, Bayern, Hessen, Nordrhein-Westfalen, Rheinland-Pfalz, Saarland, teilweise Sachsen und Thüringen'], [on(8, 15), 'Mariä Himmelfahrt', 'Saarland, teilweise Bayern'], [on(9, 20), 'Weltkindertag', 'Thüringen'], [on(10, 3), 'Tag der Deutschen Einheit'], [on(10, 31), 'Reformationstag', 'Brandenburg, Bremen, Hamburg, Mecklenburg-Vorpommern, Niedersachsen, Sachsen, Sachsen-Anhalt, Schleswig-Holstein, Thüringen'],
      [on(11, 1), 'Allerheiligen', 'Baden-Württemberg, Bayern, Nordrhein-Westfalen, Rheinland-Pfalz, Saarland'], [new Date(y, 10, 22 - (nov.getDay() + 4) % 7), 'Buß- und Bettag', 'Sachsen'], [on(12, 25), '1. Weihnachtstag'], [on(12, 26), '2. Weihnachtstag']]
      .map(([start, title, where]) => ({ title: title + (where ? ' (regional)' : ''), location: '', notes: where ? 'Gesetzlicher Feiertag in: ' + where : 'Gesetzlicher Feiertag in ganz Deutschland', day: true, start, end: new Date(y, start.getMonth(), start.getDate() + 1), cal: HOLIDAYS, people: 0 }));
    this.years.set(y, list); return list;
  }
};
Object.assign(CalendarView, {
  years: new Map(), last: 'month', all: [], allAt: 0, wheel: { sum: 0, at: 0, idle: 0 },
  // Wer in iCloud schon einen Feiertagskalender abonniert hat, braucht keinen zweiten.
  hasHolidays() { return !this.cals.some(c => /feiertag|holiday/i.test(c.name)); },
  holidaysOn(day) { return !this.hasHolidays() || this.hidden.has(HOLIDAYS.url) ? [] : Holidays.of(day.getFullYear()).filter(e => +e.start === +day); },
  setMode(m) { if (this.mode !== 'year') this.last = this.mode; this.mode = m; if (m !== 'year') this.last = m; localStorage.setItem('kalender-ansicht', m); },
  openDay(d, mode) { this.cursor = d; this.setMode(mode || (this.mode === 'year' ? this.last : this.mode)); return this.look(); },

  // --- Jahr ---
  async loadYear() {
    const token = ++this.token, y = this.cursor.getFullYear(), key = 'y' + y, from = new Date(y, 0, 1), to = new Date(y + 1, 0, 1), known = this.years.get(y);
    if (key !== this.month) { this.month = key; this.picked = null; this.events = this.expand(known || this.fromMonths(y), from, to); }
    this.draw(); this.grid.classList.add('busy');
    const items = {}, failed = [];
    try {
      await Promise.all(this.cals.map(async cal => { try { items[cal.url] = await Dav.events(cal, from, to); } catch (e) { if (e.login) throw e; failed.push(cal.name + ': ' + e.message); items[cal.url] = known && known[cal.url] || []; } }));
      if (token !== this.token) return;
      this.years.delete(y); this.years.set(y, items); while (this.years.size > 3) this.years.delete(this.years.keys().next().value);
      this.loaded = failed.length ? 0 : Date.now(); this.events = this.expand(items, from, to); this.draw();
    } finally { if (token === this.token) this.grid.classList.remove('busy'); }
    if (failed.length) toast('Nicht geladen – ' + failed.join('; '), true);
  },
  // Bis das ganze Jahr da ist: was die gemerkten Monate schon hergeben.
  fromMonths(y) {
    const out = {};
    for (const [key, items] of this.months) if (key.startsWith(y + '-')) for (const url in items) { const m = out[url] = out[url] || new Map(); for (const i of items[url]) m.set(i.url, i); }
    for (const url in out) out[url] = [...out[url].values()];
    return out;
  },
  drawYear(today) {
    const y = this.cursor.getFullYear(), tint = Pref.get('kalender-jahr-farbe', true), count = new Map(), small = innerWidth <= 640, top = this.grid.scrollTop, same = this.grid.dataset.year === String(y);
    const add = d => count.set(d.getMonth() * 32 + d.getDate(), (count.get(d.getMonth() * 32 + d.getDate()) || 0) + 1);
    if (tint) {
      for (const e of this.events) if (!this.hidden.has(e.cal.url)) for (let d = new Date(Math.max(new Date(e.start.getFullYear(), e.start.getMonth(), e.start.getDate()), new Date(y, 0, 1))), first = true; d.getFullYear() === y && (first || d < e.end); d = new Date(y, d.getMonth(), d.getDate() + 1), first = false) add(d);
      for (let d = new Date(y, 0, 1); d.getFullYear() === y; d = new Date(y, d.getMonth(), d.getDate() + 1)) for (const x of [...this.birthsOn(d), ...this.holidaysOn(d)]) add(x.start);
    }
    let timer;
    const list = (d, el) => { const all = this.on(d); menuBelow(el, [...all.slice(0, 12).map(e => ({ icon: e.cal.gift ? 'gift' : e.cal.star ? 'star' : 'cal', text: (e.day ? '' : this.time(e.start) + '  ') + e.title, run: () => this.details(e) })), all.length ? null : false, { icon: 'cal', text: 'Tag anzeigen', run: () => this.openDay(d, 'day') }, { icon: 'cal', text: 'Monat anzeigen', run: () => this.openDay(d, 'month') }].filter(i => i !== false), d.toLocaleDateString('de', { weekday: 'long', day: 'numeric', month: 'long' }) + (all.length ? '' : ' – keine Termine')); };
    this.grid.dataset.year = y; this.grid.style.gridTemplateRows = '';
    this.grid.replaceChildren(...Array.from({ length: 12 }, (_, m) => {
      const lead = (new Date(y, m, 1).getDay() + 6) % 7, now = new Date(), name = new Date(y, m, 1).toLocaleDateString('de', { month: 'long' });
      return h('section', { class: 'ym' + (now.getFullYear() === y && now.getMonth() === m ? ' now' : ''), onclick: small ? guard(() => this.openDay(new Date(y, m, 1), 'month')) : null }, h('button', { type: 'button', class: 'yname', onclick: guard(x => { x.stopPropagation(); return this.openDay(new Date(y, m, 1), 'month'); }) }, name), h('div', { class: 'ydays' }, 'MDMDFSS'.split('').map(x => h('b', {}, x)),
        Array.from({ length: 42 }, (_, i) => {
          const d = new Date(y, m, i - lead + 1), n = count.get(m * 32 + d.getDate()) || 0;
          if (d.getMonth() !== m) return h('span', { class: 'yout' }, small ? '' : String(d.getDate()));
          const cls = 'yd' + (n ? ' n' + Math.min(3, n) : '') + (i % 7 > 4 ? ' end' : '') + (d.toDateString() === today ? ' today' : '');
          if (small) return h('span', { class: cls }, String(d.getDate()));
          // Ein Klick zeigt die Termine, ein Doppelklick oeffnet den Tag in der vorigen Ansicht.
          return h('button', { type: 'button', class: cls, 'aria-label': d.toLocaleDateString('de', { dateStyle: 'full' }) + (n ? `, ${n} Termine` : ''), onclick: x => { clearTimeout(timer); const el = x.currentTarget; if (x.detail === 0) list(d, el); else if (x.detail === 1) timer = setTimeout(() => { if (el.isConnected) list(d, el); }, 240); }, ondblclick: guard(() => { clearTimeout(timer); closeMenu(); return this.openDay(d); }) }, String(d.getDate()));
        })));
    }));
    if (same) this.grid.scrollTop = top; else { const now = small && this.grid.children[this.cursor.getMonth()]; this.grid.scrollTop = now ? now.offsetTop - this.grid.offsetTop - 8 : 0; }
  },

  // --- Kleiner Monatskalender in der Seitenleiste ---
  drawLeaf(turn) {
    const c = this.cursor, key = this.key(); if (!this.leafBox) return;
    if (!turn && this.leafKey !== key) { this.leafKey = key; this.leaf = new Date(c.getFullYear(), c.getMonth(), 1); }
    const f = this.leaf, first = 1 - (f.getDay() + 6) % 7, today = new Date().toDateString(), go = n => () => { this.leaf = new Date(f.getFullYear(), f.getMonth() + n, 1); this.drawLeaf(true); };
    this.leafBox.replaceChildren(h('div', { class: 'leafhead' }, iconButton('back', 'Voriger Monat im Minikalender', go(-1)), h('b', {}, f.toLocaleDateString('de', { month: 'long', year: 'numeric' })), iconButton('next', 'Nächster Monat im Minikalender', go(1))),
      h('div', { class: 'leafdays' }, 'MDMDFSS'.split('').map(x => h('b', {}, x)), Array.from({ length: 42 }, (_, i) => {
        const d = new Date(f.getFullYear(), f.getMonth(), first + i);
        return h('button', { type: 'button', class: (d.getMonth() !== f.getMonth() ? 'out' : '') + (d.toDateString() === today ? ' today' : '') + (d.toDateString() === c.toDateString() ? ' sel' : ''), 'aria-label': d.toLocaleDateString('de', { dateStyle: 'full' }), onclick: guard(() => { this.cursor = d; this.picked = null; pane(1); return this.look(); }) }, String(d.getDate()));
      })));
  },

  // --- Suche ueber alle eingeblendeten Kalender ---
  buildFind() {
    let timer;
    this.query = h('input', { type: 'search', placeholder: 'Termine suchen', 'aria-label': 'Termine suchen', autocomplete: 'off', oninput: () => { clearTimeout(timer); timer = setTimeout(guard(() => { this.drawFound(); return this.loadAll(); }), 150); }, onkeydown: e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeFind(); } else if (e.key === 'Enter') { const b = this.hits.querySelector('button'); if (b) b.click(); } } });
    this.hits = h('div', { class: 'scroll hits' });
    this.finder = h('aside', { class: 'finder', hidden: true, 'aria-label': 'Suche' }, h('div', { class: 'findhead' }, h('div', { class: 'search' }, icon('search'), this.query), iconButton('close', 'Suche schließen', () => this.closeFind())), this.hits);
    return this.finder;
  },
  openFind: guard(async function () { const v = CalendarView; pane(1); v.finder.hidden = false; v.query.focus(); v.query.select(); v.drawFound(); await v.loadAll(); }),
  closeFind() { if (!this.finder || this.finder.hidden) return false; this.finder.hidden = true; return true; },
  back() { return this.closeFind(); },
  async loadAll() {
    if (this.finding || Date.now() - this.allAt < 120000) return this.finding;
    return this.finding = (async () => {
      const failed = [], now = new Date(), limit = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()), out = [];
      this.searching = true; this.drawFound();
      try {
        await Promise.all(this.cals.map(async cal => {
          let items;
          try { items = await Dav.events(cal); } catch (e) {
            if (e.login) throw e;
            // Manche Kalender geben ohne Zeitraum nichts heraus: dann fuenf Jahre zurueck und zwei voraus.
            try { items = await Dav.events(cal, new Date(now.getFullYear() - 5, 0, 1), new Date(now.getFullYear() + 3, 0, 1)); } catch (x) { if (x.login) throw x; failed.push(cal.name + ': ' + x.message); return; }
          }
          for (const item of items) {
            const series = /^RRULE/m.test(item.data); let list;
            try { list = Ical.instances(item, new Date(1900, 0, 1), series ? limit : new Date(2200, 0, 1)).sort((a, b) => a.start - b.start); } catch (e) { console.warn(e.message); continue; }
            // Von einer Serie reichen der letzte und die naechsten Termine.
            if (series) { const next = list.findIndex(e => e.start >= now); list = next < 0 ? list.slice(-1) : list.slice(Math.max(0, next - 1), next + 5); }
            for (const e of list) out.push({ ...e, cal });
          }
        }));
        this.all = out; this.allAt = failed.length ? 0 : Date.now();
      } finally { this.searching = false; this.finding = null; this.drawFound(); }
      if (failed.length) toast('Nicht durchsucht – ' + failed.join('; '), true);
    })();
  },
  matches(text) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean), now = new Date(), y = now.getFullYear(), today = new Date(y, now.getMonth(), now.getDate()); if (!words.length) return null;
    const extra = []; for (const n of [y, y + 1]) { if (this.hasHolidays()) extra.push(...Holidays.of(n)); for (const b of this.births || []) { const d = new Date(n, b.m, Math.min(b.d, new Date(n, b.m + 1, 0).getDate())), e = this.birthsOn(d).find(x => x.title === 'Geburtstag von ' + b.name); if (e) extra.push(e); } }
    const hit = [...this.all, ...extra].filter(e => { if (this.hidden.has(e.cal.url)) return false; const t = (e.cal.star ? e.title : `${e.title} ${e.location} ${e.notes}`).toLowerCase(); // Laendernamen in den Feiertagsnotizen stoeren nur
      return words.every(w => t.includes(w)); });
    return { next: hit.filter(e => e.end > today).sort((a, b) => a.start - b.start), past: hit.filter(e => e.end <= today).sort((a, b) => b.start - a.start) };
  },
  drawFound() {
    if (this.finder.hidden) return;
    const m = this.matches(this.query.value), max = 100;
    const row = e => h('button', { type: 'button', class: 'hit', style: `--c:${e.cal.color}`, onclick: guard(() => this.reveal(e)) }, h('strong', {}, e.title), h('small', {}, e.start.toLocaleDateString('de', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + (e.day ? '' : ', ' + this.time(e.start)) + (e.series ? ' · Serie' : '')), e.location ? h('small', {}, Maps.query(e.location)) : null);
    const part = (name, list) => list.length ? [h('h3', {}, name), list.slice(0, max).map(row), list.length > max ? h('p', { class: 'muted' }, `${list.length - max} weitere – bitte genauer suchen`) : null] : [];
    this.hits.replaceChildren(...[m ? [part('Kommende', m.next), part('Vergangene', m.past)] : [], this.searching ? h('p', { class: 'muted' }, 'Kalender werden durchsucht …') : m && !m.next.length && !m.past.length ? h('p', { class: 'muted' }, 'Keine Termine gefunden') : m ? null : h('p', { class: 'muted' }, 'Sucht in Titel, Ort und Notizen.')].flat(Infinity).filter(Boolean));
  },
  // Treffer im Kalender zeigen und hervorheben
  async reveal(e) {
    if (innerWidth <= 1000) this.closeFind();
    await this.openDay(new Date(e.start.getFullYear(), e.start.getMonth(), e.start.getDate()));
    const same = x => x.title === e.title && +x.start === +e.start && x.cal.url === e.cal.url;
    this.picked = this.on(this.cursor).find(same) || null; this.draw();
    const el = this.grid.querySelector('.ev.on'), body = this.grid.querySelector('.wbody');
    if (el && body && body.contains(el)) body.scrollTop = Math.max(0, el.offsetTop - 2 * HOUR);
  },

  // --- Blaettern ---
  turn(n, across) {
    const slide = this.grid.animate && !matchMedia('(prefers-reduced-motion:reduce)').matches;
    guard(() => this.step(n))();
    if (slide) this.grid.animate([{ transform: across ? `translateX(${n * 36}px)` : `translateY(${n * 36}px)`, opacity: .35 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
  },
  bindTurning(el) {
    const w = this.wheel;
    el.addEventListener('wheel', x => {
      if (x.ctrlKey || x.metaKey) return;
      const dx = x.shiftKey && !x.deltaX ? x.deltaY : x.deltaX, dy = x.shiftKey ? 0 : x.deltaY, across = Math.abs(dx) > Math.abs(dy), now = Date.now(), unit = x.deltaMode ? 40 : 1;
      if (!across) {
        if (this.mode !== 'month' && this.mode !== 'year') return;
        // Im Jahr erst rollen, was nicht ins Fenster passt; am Rand geht es nach einer kurzen Pause ins naechste Jahr.
        if (this.mode === 'year' && (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1)) { w.at = now; w.sum = 0; return; }
      }
      x.preventDefault();
      if (now - w.idle > 200) w.sum = 0; w.idle = now;
      if (now - w.at < 320) return;
      w.sum += (across ? dx : dy) * unit;
      if (Math.abs(w.sum) >= 50) { const n = Math.sign(w.sum); w.sum = 0; w.at = now; this.turn(n, across); }
    }, { passive: false });
    let from = null;
    el.addEventListener('touchstart', x => { from = x.touches.length === 1 ? { x: x.touches[0].clientX, y: x.touches[0].clientY, t: Date.now() } : null; }, { passive: true });
    el.addEventListener('touchcancel', () => { from = null; });
    el.addEventListener('touchend', x => {
      if (!from || document.querySelector('.menu,dialog')) { from = null; return; }
      const p = x.changedTouches[0], dx = p.clientX - from.x, dy = p.clientY - from.y, quick = Date.now() - from.t < 700; from = null; if (!quick) return;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 1.6 * Math.abs(dy)) this.turn(dx < 0 ? 1 : -1, true);
      else if (this.mode === 'month' && Math.abs(dy) > 50 && Math.abs(dy) > 1.6 * Math.abs(dx)) this.turn(dy < 0 ? 1 : -1, false);
    }, { passive: true });
  },
  askDate() {
    const p = n => String(n).padStart(2, '0'), c = this.cursor, input = h('input', { type: 'date', class: 'field', 'aria-label': 'Datum', value: `${c.getFullYear()}-${p(c.getMonth() + 1)}-${p(c.getDate())}` });
    dialog('Gehe zu Datum', input, [{ text: 'Abbrechen' }, { text: 'Anzeigen', kind: 'primary', run: () => { const [y, m, d] = input.value.split('-').map(Number); if (!y || y < 1900 || y > 2199) throw new Error('Bitte gib ein gültiges Datum ein.'); pane(1); guard(() => this.openDay(new Date(y, m - 1, d)))(); } }]);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.closest('dialog').querySelector('.primary').click(); } });
    input.focus();
  },
  options() {
    const flag = (key, d, text) => ({ icon: Pref.get(key, d) ? 'check' : 'minus', text, run: () => { Pref.set(key, !Pref.get(key, d)); this.draw(); } });
    return [{ icon: 'cal', text: 'Gehe zu Datum …', run: () => this.askDate() }, flag('kalender-kw', false, 'Kalenderwochen im Monat'), flag('kalender-jahr-farbe', true, 'Tage mit Terminen im Jahr einfärben')];
  },
  keys(x) {
    if (active !== this || Setup.open || x.altKey || x.defaultPrevented || document.querySelector('dialog,.menu')) return;
    const mod = x.ctrlKey || x.metaKey, k = x.key.toLowerCase(), view = { Digit1: 'day', Digit2: 'week', Digit3: 'month', Digit4: 'year' }[x.code];
    let run = null;
    if (mod && !x.shiftKey && view) run = () => { this.setMode(view); return this.look(); };
    else if (mod && k === 't') run = x.shiftKey ? () => this.askDate() : () => { this.cursor = new Date(); return this.look(); };
    else if (mod && !x.shiftKey && k === 'f') run = () => this.openFind();
    else if (mod && !x.shiftKey && k === 'n') run = () => this.edit(null, this.cursor);
    else if (!mod && !x.shiftKey && !x.target.closest('input,textarea,select,.grip') && (k === 'arrowleft' || k === 'arrowright')) run = () => this.step(k === 'arrowleft' ? -1 : 1);
    if (run) { x.preventDefault(); guard(run)(); }
  }
});
addEventListener('keydown', x => CalendarView.keys(x));
