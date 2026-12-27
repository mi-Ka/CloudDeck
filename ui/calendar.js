'use strict';
const DAY = 86400000;
const HOUR = 56, BDAY = { url: 'geburtstage', name: 'Geburtstage', color: '#8e8e93', writable: false, gift: true };
const CalendarView = {
  cals: [], hidden: new Set(JSON.parse(localStorage.getItem('kalender-aus') || '[]')), mode: localStorage.getItem('kalender-ansicht') || 'month', cursor: new Date(), events: [], births: null, months: new Map(), month: '', loaded: 0, token: 0, drag: null, picked: null, timer: null,
  async show(app) {
    this.side = h('nav', { class: 'side', 'aria-label': 'Kalender' });
    this.title = h('h1', {}); this.grid = h('div', { class: 'grid' }); this.agenda = h('div', { class: 'agenda' });
    this.modes = h('div', { class: 'seg', role: 'group', 'aria-label': 'Ansicht' }, [['day', 'Tag'], ['week', 'Woche'], ['month', 'Monat']].map(([m, t]) => h('button', { type: 'button', 'data-mode': m, onclick: guard(() => { this.mode = m; localStorage.setItem('kalender-ansicht', m); return this.look(); }) }, t)));
    app.replaceChildren(this.side, h('section', { class: 'cal' }, h('header', {}, iconButton('back', 'Kalenderliste', () => pane(0), { class: 'ib phone' }), sideToggle('back'), this.title,
      iconButton('back', 'Zurück blättern', guard(() => this.step(-1))), h('button', { type: 'button', class: 'pill', onclick: guard(() => { this.cursor = new Date(); return this.look(); }) }, 'Heute'), iconButton('next', 'Weiter blättern', guard(() => this.step(1))),
      iconButton('plus', 'Neuer Termin', () => this.edit(null, this.cursor))), this.modes, this.grid, this.agenda));
    pane(1);
    this.grid.replaceChildren(spinner());
    const [cals, months] = await Promise.all([Cache.get('kalender'), Cache.get('termine')]);
    this.cals = cals || []; this.months = new Map(months || []); this.month = '';
    this.drawSide();
    return this.resume();
  },
  // Gemerkten Stand sofort zeigen, dann Kalender, Termine und Geburtstage abgleichen.
  async resume() {
    clearInterval(this.timer); this.timer = setInterval(() => this.now(), 60000);
    this.loadBirths().catch(e => { console.warn(e.message); if (!this.births) toast('Geburtstage nicht geladen – ' + e.message, true); });
    const first = this.cals.length ? this.load() : null; if (first) first.catch(() => {});
    const cals = await Dav.calendars();
    if (JSON.stringify(cals) !== JSON.stringify(this.cals)) { this.cals = cals; Cache.set('kalender', cals); this.drawSide(); this.month = ''; await this.load(); } else await first;
  },
  hide() { clearInterval(this.timer); this.token++; this.loaded = 0; closeMenu(); },
  // Den Geburtstagskalender liefert iCloud nicht ueber CalDAV: aus den Kontakten bilden.
  async loadBirths() {
    const use = () => {
      const now = Book.births(); if (!now || JSON.stringify(now) === JSON.stringify(this.births)) return;
      this.births = now; if (this.grid.isConnected) { this.drawSide(); if (this.cals.length) this.draw(); }
    };
    await Book.load(); use(); await Book.sync(); use();
  },
  birthsOn(day) {
    if (!this.births || this.hidden.has(BDAY.url)) return [];
    return this.births.filter(b => b.m === day.getMonth() && Math.min(b.d, new Date(day.getFullYear(), b.m + 1, 0).getDate()) === day.getDate()).map(b => ({ title: 'Geburtstag von ' + b.name, location: '', notes: b.y && day.getFullYear() > b.y ? `Wird ${day.getFullYear() - b.y}` : '', day: true, start: day, end: new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1), cal: BDAY, people: 0 }));
  },
  drawSide() {
    const item = c => h('label', { class: 'nav' }, h('input', { type: 'checkbox', class: 'check', checked: !this.hidden.has(c.url), style: `--c:${c.color}`, onchange: e => {
      if (e.target.checked) this.hidden.delete(c.url); else this.hidden.add(c.url);
      localStorage.setItem('kalender-aus', JSON.stringify([...this.hidden])); this.draw();
    } }), c.gift && icon('gift'), h('span', {}, c.name));
    this.side.replaceChildren(grip('side'), h('header', {}, sideToggle('desk'), h('i', { class: 'gap' }), h('button', { type: 'button', class: 'pill phone', onclick: () => pane(1) }, 'Fertig'), viewMenu(() => { this.loaded = 0; return this.resume(); })),
      h('div', { class: 'rows' }, h('div', { class: 'section' }, h('h2', {}, 'Kalender')), this.cals.map(item), this.births && this.births.length ? [h('h3', { class: 'sub' }, 'Aus Kontakten'), item(BDAY)] : null));
  },
  step(n) { const c = this.cursor, d = { day: 1, week: 7 }[this.mode]; this.cursor = d ? new Date(c.getFullYear(), c.getMonth(), c.getDate() + d * n) : new Date(c.getFullYear(), c.getMonth() + n, 1); return this.look(); },
  range(mode = this.mode) {
    const c = this.cursor, week = mode === 'week', first = week ? c : new Date(c.getFullYear(), c.getMonth(), 1);
    const from = new Date(first.getFullYear(), first.getMonth(), first.getDate() - (first.getDay() + 6) % 7);
    const days = week ? 7 : Math.ceil((new Date(c.getFullYear(), c.getMonth() + 1, 0).getDate() + (first.getDay() + 6) % 7) / 7) * 7;
    return [from, new Date(from.getFullYear(), from.getMonth(), from.getDate() + days), days];
  },
  // Blaettern und Umschalten: Innerhalb eines Monats ist alles schon da.
  look() { if (this.month === this.key() && Date.now() - this.loaded < 60000) { this.draw(); return; } return this.load(); },
  key() { return this.cursor.getFullYear() + '-' + this.cursor.getMonth(); },
  expand(items, from, to) { return this.cals.flatMap(cal => (items[cal.url] || []).flatMap(i => Ical.instances(i, from, to).map(e => ({ ...e, cal })))).sort((a, b) => b.day - a.day || a.start - b.start); },
  // Termine eines Monatsblatts; bei einem Fehler bleibt fuer diesen Kalender der alte Stand.
  async fetchMonth(key, from, to, failed = []) {
    const old = this.months.get(key) || {}, items = {};
    await Promise.all(this.cals.map(async cal => { try { items[cal.url] = await Dav.events(cal, from, to); } catch (e) { if (e.login) throw e; failed.push(cal.name + ': ' + e.message); items[cal.url] = old[cal.url] || []; } }));
    this.months.delete(key); this.months.set(key, items);
    while (this.months.size > 12) this.months.delete(this.months.keys().next().value);
    Cache.set('termine', [...this.months]);
    return items;
  },
  async load() {
    // Ein Monatsblatt besteht aus ganzen Wochen und enthaelt damit auch jede Woche und jeden Tag des Monats.
    const token = ++this.token, key = this.key(), [from, to] = this.range('month'), known = this.months.get(key), sign = x => JSON.stringify(x);
    if (key !== this.month) { this.month = key; this.picked = null; this.events = known ? this.expand(known, from, to) : []; }
    this.draw(); this.grid.classList.add('busy');
    const failed = [];
    try {
      const items = await this.fetchMonth(key, from, to, failed);
      if (token !== this.token) return;
      this.loaded = failed.length ? 0 : Date.now(); this.grid.classList.remove('busy');
      if (!known || sign(known) !== sign(items)) { this.picked = null; this.events = this.expand(items, from, to); this.draw(); }
    } finally { if (token === this.token) this.grid.classList.remove('busy'); }
    if (failed.length) return toast('Nicht geladen – ' + failed.join('; '), true);
    this.ahead(token).catch(e => console.warn(e.message));
  },
  // Nachbarmonate im Hintergrund holen, damit Blaettern nicht wartet.
  async ahead(token) {
    const c = this.cursor;
    for (const n of [1, -1]) {
      const first = new Date(c.getFullYear(), c.getMonth() + n, 1), key = first.getFullYear() + '-' + first.getMonth();
      if (this.months.has(key)) continue;
      const [from, to] = this.range.call({ cursor: first, mode: 'month' });
      await new Promise(r => setTimeout(r, 300)); if (token !== this.token) return;
      const failed = []; await this.fetchMonth(key, from, to, failed); if (failed.length) this.months.delete(key);
    }
  },
  on(day) { const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1); return [...this.birthsOn(day), ...this.events.filter(e => !this.hidden.has(e.cal.url) && e.start < next && (e.end > day || +e.start >= +day))]; },
  time: d => d.toLocaleTimeString('de', { hour: '2-digit', minute: '2-digit' }),
  movable: e => e.cal.writable && !e.people && !e.series,
  chip(e, day) {
    return h('button', { type: 'button', class: 'ev' + (e.day ? ' full' : '') + (this.picked === e ? ' on' : ''), style: `--c:${e.cal.color}`, title: e.title, onclick: x => { x.stopPropagation(); this.details(e); }, ondblclick: x => x.stopPropagation(),
      oncontextmenu: x => { x.preventDefault(); x.stopPropagation(); this.menu(e, x.clientX, x.clientY); }, draggable: this.movable(e) && !touch(),
      ondragstart: x => { this.drag = { e, day, dy: x.clientY - x.currentTarget.getBoundingClientRect().top }; x.dataTransfer.effectAllowed = 'move'; x.dataTransfer.setData('text/plain', e.title); }, ondragend: () => { this.drag = null; } },
    e.cal.gift ? icon('gift') : !e.day && e.start >= day ? h('time', {}, this.time(e.start)) : null, h('span', {}, e.title));
  },
  menu(e, x, y) {
    const can = e.cal.writable && !e.people;
    openMenu(x, y, [{ icon: 'select', text: 'Details anzeigen', run: () => this.details(e) }, ...(can ? [{ icon: 'compose', text: 'Bearbeiten …', run: () => this.edit(e) }, null, { icon: 'trash', text: 'Löschen …', danger: true, run: () => this.remove(e) }] : [])]);
  },
  emptyMenu(x, day, exact) { x.preventDefault(); openMenu(x.clientX, x.clientY, [{ icon: 'plus', text: 'Neuer Termin …', run: () => this.edit(null, day, exact) }]); },
  // Ziel fuer das Ziehen von Terminen. at(event) liefert den neuen Beginn.
  target(el, at) {
    el.addEventListener('dragover', x => { if (this.drag) { x.preventDefault(); x.dataTransfer.dropEffect = 'move'; el.classList.add('drop'); } });
    el.addEventListener('dragleave', x => { if (!el.contains(x.relatedTarget)) el.classList.remove('drop'); });
    el.addEventListener('drop', guard(async x => { x.preventDefault(); el.classList.remove('drop'); const d = this.drag; this.drag = null; if (d) await this.move(d.e, at(x, d)); }));
    return el;
  },
  // Verschiebt um ganze Tage: Uhrzeit bleibt.
  shift(d, day) { const s = d.e.start, n = Math.round((Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) - Date.UTC(d.day.getFullYear(), d.day.getMonth(), d.day.getDate())) / DAY); return new Date(s.getFullYear(), s.getMonth(), s.getDate() + n, s.getHours(), s.getMinutes(), s.getSeconds()); },
  async move(e, start) {
    if (+start === +e.start || !this.movable(e)) return;
    const wall = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    const set = e.day ? { DTSTART: Ical.line('DTSTART', wall(start), true), DTEND: Ical.line('DTEND', wall(start) + wall(e.end) - wall(e.start), true) }
      : { DTSTART: Ical.line('DTSTART', +start, false, 'UTC'), DTEND: Ical.line('DTEND', +start + (e.end - e.start), false, 'UTC') };
    this.grid.classList.add('busy');
    try { await Dav.put(e.item.url, 'text/calendar', Ical.rewrite(e.item.data, { set }), e.item.etag); toast('Verschoben auf ' + start.toLocaleDateString('de', { weekday: 'short', day: 'numeric', month: 'long' }) + (e.day ? '' : ', ' + this.time(start))); } finally { await this.load(); }
  },
  draw() {
    const [from, , days] = this.range(), c = this.cursor, today = new Date().toDateString(), at = i => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    this.title.replaceChildren(h('b', {}, c.toLocaleDateString('de', { month: 'long' })), ' ' + c.getFullYear());
    for (const b of this.modes.children) b.setAttribute('aria-pressed', String(b.dataset.mode === this.mode));
    const old = this.grid.querySelector('.wbody'), top = old && this.grid.dataset.mode === this.mode ? old.scrollTop : (c.toDateString() === today ? Math.max(0, new Date().getHours() - 4) : 7) * HOUR;
    this.grid.dataset.mode = this.mode; this.grid.className = `grid ${this.mode === 'day' ? 'oneday' : this.mode}` + (this.grid.classList.contains('busy') ? ' busy' : '');
    if (this.mode === 'week') this.grid.replaceChildren(...this.hours(Array.from({ length: 7 }, (_, i) => at(i)), today));
    else if (this.mode === 'day') this.drawDay(at, days, today);
    else {
      this.grid.style.gridTemplateRows = `34px repeat(${days / 7},minmax(0,1fr))`;
      this.grid.replaceChildren(...['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d, i) => h('div', { class: 'wd' + (new Date().getMonth() === c.getMonth() && new Date().getFullYear() === c.getFullYear() && (new Date().getDay() + 6) % 7 === i ? ' now' : '') }, d)), ...Array.from({ length: days }, (_, i) => {
        const d = at(i), list = this.on(d);
        return this.target(h('div', { class: 'day' + (d.getMonth() !== c.getMonth() ? ' out' : '') + (i % 7 > 4 ? ' end' : '') + (d.toDateString() === today ? ' today' : '') + (d.toDateString() === c.toDateString() ? ' sel' : ''), onclick: () => { this.cursor = d; if (d.getMonth() === c.getMonth()) { for (const x of this.grid.querySelectorAll('.sel')) x.classList.remove('sel'); this.grid.children[i + 7].classList.add('sel'); this.drawAgenda(); } else guard(() => this.look())(); }, ondblclick: () => this.edit(null, d), oncontextmenu: x => this.emptyMenu(x, d) },
          h('button', { type: 'button', class: 'num', 'aria-label': d.toLocaleDateString('de', { dateStyle: 'full' }) + `, ${list.length} Termine` }, String(d.getDate())), list.slice(0, list.length > 4 ? 3 : 4).map(e => this.chip(e, d)), list.length > 4 ? h('button', { type: 'button', class: 'more', onclick: x => { x.stopPropagation(); this.cursor = d; this.mode = 'day'; guard(() => this.look())(); } }, `+${list.length - 3} weitere`) : null,
          h('span', { class: 'dots' }, list.slice(0, 4).map(e => h('i', { style: `background:${e.cal.color}` })))), (x, g) => this.shift(g, d));
      }));
    }
    const body = this.grid.querySelector('.wbody'); if (body) { body.scrollTop = top; this.now(); }
    if (this.mode !== 'month') this.grid.style.gridTemplateRows = '';
    this.drawAgenda();
  },
  drawAgenda() {
    const c = this.cursor, list = this.on(new Date(c.getFullYear(), c.getMonth(), c.getDate()));
    this.agenda.hidden = this.mode !== 'month';
    this.agenda.replaceChildren(h('h2', {}, c.toLocaleDateString('de', { weekday: 'long', day: 'numeric', month: 'long' })), ...(list.length ? list.map(e => h('button', { type: 'button', class: 'item', style: `--c:${e.cal.color}`, onclick: () => this.details(e) }, h('time', {}, e.day ? 'ganztägig' : this.time(e.start)), h('span', {}, h('strong', {}, e.title), e.location ? h('small', {}, e.location) : null))) : [h('p', { class: 'muted' }, 'Keine Termine')]));
  },
  // Stundenraster fuer einen oder mehrere Tage
  hours(dates, today) {
    const cols = `grid-template-columns:72px repeat(${dates.length},minmax(0,1fr))`;
    const head = h('div', { class: 'whead', style: cols }, dates.length > 1 ? [h('span'), dates.map(d => h('button', { type: 'button', class: 'dayname' + (d.toDateString() === today ? ' today' : ''), title: 'Tag anzeigen', onclick: guard(() => { this.cursor = d; this.mode = 'day'; return this.look(); }) }, h('b', {}, String(d.getDate())), ' ' + d.toLocaleDateString('de', { weekday: 'short' }).replace('.', '')))] : null,
      h('span', { class: 'allday' }, 'Ganztägig'), dates.map(d => this.target(h('div', { class: 'whole', ondblclick: () => this.edit(null, d), oncontextmenu: x => this.emptyMenu(x, d) }, this.on(d).filter(e => e.day).map(e => this.chip(e, d))), (x, g) => this.shift(g, d))));
    const columns = dates.map(d => {
      const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      const hour = x => new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.min(23, Math.max(0, Math.floor((x.clientY - col.getBoundingClientRect().top) / HOUR))));
      const create = x => { if (x.target === col) this.edit(null, hour(x), true); };
      const col = h('div', { class: 'col' + (d.getDay() % 6 ? '' : ' end'), 'data-day': d.toDateString(), [touch() ? 'onclick' : 'ondblclick']: create, oncontextmenu: x => this.emptyMenu(x, hour(x), true) });
      // Ganztaegige Termine bleiben ganztaegig: im Raster nur den Tag uebernehmen. Uhrzeiten auf Viertelstunden runden.
      this.target(col, (x, g) => g.e.day ? this.shift(g, d) : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, Math.min(95, Math.max(0, Math.round((x.clientY - g.dy - col.getBoundingClientRect().top) / HOUR * 4))) * 15));
      const lanes = [], placed = this.on(d).filter(e => !e.day).map(e => { const s = Math.max(e.start, d), n = Math.max(s + 20 * 60000, Math.min(e.end, next)); let l = lanes.findIndex(x => x <= s); if (l < 0) l = lanes.push(0) - 1; lanes[l] = n; return { e, s, n, l }; });
      for (const p of placed) {
        const m = t => { const x = new Date(t); return t >= +next ? 1440 : x.getHours() * 60 + x.getMinutes(); }, b = this.chip(p.e, d);
        b.style.cssText += `;top:${m(p.s) * HOUR / 60}px;height:${Math.max(18, (m(p.n) - m(p.s)) * HOUR / 60 - 2)}px;left:${p.l * 100 / lanes.length}%;width:calc(${100 / lanes.length}% - 3px)`;
        col.append(b);
      }
      return col;
    });
    return [head, h('div', { class: 'wbody', style: cols }, h('div', { class: 'hours' }, Array.from({ length: 24 }, (_, i) => h('span', {}, i ? String(i).padStart(2, '0') + ' Uhr' : ''))), columns)];
  },
  now() {
    const body = this.grid && this.grid.querySelector('.wbody'); if (!body) return;
    body.querySelectorAll('.nowline,.nowdot').forEach(e => e.remove());
    const n = new Date(), col = body.querySelector(`[data-day="${n.toDateString()}"]`); if (!col) return;
    const y = (n.getHours() * 60 + n.getMinutes()) * HOUR / 60;
    body.append(h('div', { class: 'nowline', style: `top:${y}px` }, h('span', {}, this.time(n)))); col.append(h('i', { class: 'nowdot', style: `top:${y}px` }));
  },
  drawDay(at, days, today) {
    const c = this.cursor, d = new Date(c.getFullYear(), c.getMonth(), c.getDate());
    this.panel = h('div', { class: 'panel' });
    this.grid.replaceChildren(h('div', { class: 'left' }, h('div', { class: 'bigday' }, h('strong', {}, String(d.getDate())), d.toLocaleDateString('de', { weekday: 'long' })), this.hours([d], today)),
      h('div', { class: 'right' }, h('div', { class: 'mini' }, ['M', 'D', 'M', 'D', 'F', 'S', 'S'].map(x => h('b', {}, x)), Array.from({ length: days }, (_, i) => { const x = at(i); return x.getMonth() !== c.getMonth() ? h('span') : h('button', { type: 'button', class: (x.toDateString() === today ? 'today' : '') + (+x === +d ? ' sel' : '') + (this.on(x).length ? ' has' : ''), 'aria-label': x.toLocaleDateString('de', { dateStyle: 'full' }), onclick: () => { this.cursor = x; this.picked = null; this.draw(); } }, String(x.getDate())); })), this.panel));
    this.drawPanel();
  },
  drawPanel() { const e = this.picked; this.panel.replaceChildren(e ? h('div', { class: 'about' }, h('h2', {}, e.title), this.facts(e), h('div', { class: 'actions' }, e.cal.writable && !e.people ? [h('button', { type: 'button', class: 'danger', onclick: () => this.remove(e) }, 'Löschen'), h('button', { type: 'button', onclick: () => this.edit(e) }, 'Bearbeiten')] : null)) : empty('Kein Ereignis ausgewählt')); },
  facts(e) {
    const end = e.day ? new Date(e.end - 1) : e.end, same = e.start.toDateString() === end.toDateString(), date = d => d.toLocaleDateString('de', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
    const when = e.day ? date(e.start) + (same ? '' : ' – ' + date(end)) : `${date(e.start)}, ${this.time(e.start)} – ${same ? '' : date(end) + ', '}${this.time(end)}`;
    const row = (k, v) => v && h('div', { class: 'kv' }, h('span', {}, k), h('div', {}, v));
    return h('div', {}, row('Wann', when), row('Kalender', e.cal.name), row('Ort', e.location), row('Notizen', e.notes), e.series && row('Serie', 'Dieser Termin wiederholt sich.'),
      e.people && e.cal.writable ? h('p', { class: 'muted' }, 'Termine mit Teilnehmern änderst du auf iCloud.com, damit keine Absagen oder Änderungen ungewollt verschickt werden.') : null);
  },
  details(e) {
    if (this.mode === 'day' && this.panel.offsetParent) { this.picked = e; this.draw(); return; }
    const editable = e.cal.writable && !e.people;
    const close = dialog(e.title, this.facts(e), [
      ...(editable ? [{ text: 'Löschen', kind: 'danger', run: () => { close(); this.remove(e); return false; } }, { text: 'Bearbeiten', run: () => { close(); this.edit(e); return false; } }] : []), { text: 'Fertig', kind: 'primary' }]);
  },
  remove(e) {
    const all = async () => { await Dav.remove(e.item.url, e.item.etag); toast('Gelöscht'); await this.load(); };
    const one = async () => {
      const at = e.rid || { wall: e.wall, day: e.day, tz: e.tz };
      const text = Ical.rewrite(e.item.data, { extra: [Ical.line('EXDATE', at.wall, at.day, at.tz)], dropRid: +Ical.real(at) });
      await Dav.put(e.item.url, 'text/calendar', text, e.item.etag); toast('Termin gelöscht'); await this.load();
    };
    dialog('Termin löschen?', h('p', {}, `„${e.title}“ wird aus deinem iCloud-Kalender gelöscht.`), [{ text: 'Abbrechen' }, ...(e.series ? [{ text: 'Nur diesen', kind: 'danger', run: one }, { text: 'Ganze Serie', kind: 'danger', run: all }] : [{ text: 'Löschen', kind: 'danger', run: all }])]);
  },
  edit(e, day, exact) {
    const cals = this.cals.filter(c => c.writable);
    if (!cals.length) return toast('Kein beschreibbarer Kalender gefunden', true);
    const p = n => String(n).padStart(2, '0'), ds = d => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, ts = d => `${p(d.getHours())}:${p(d.getMinutes())}`;
    let s = e ? e.start : new Date(day), n = e ? (e.day ? new Date(e.end - 1) : e.end) : null;
    if (!e) { s = new Date(s); if (!exact) s.setHours(new Date().getHours() + 1, 0, 0, 0); n = new Date(+s + 3600000); }
    const f = { title: h('input', { value: e ? e.title : '', placeholder: 'Titel' }), location: h('input', { value: e ? e.location : '' }), day: h('input', { type: 'checkbox', checked: !!e && e.day, onchange: () => sync() }),
      d1: h('input', { type: 'date', value: ds(s), 'aria-label': 'Beginn Datum' }), t1: h('input', { type: 'time', value: e && e.day ? '09:00' : ts(s), 'aria-label': 'Beginn Uhrzeit' }), d2: h('input', { type: 'date', value: ds(n), 'aria-label': 'Ende Datum' }), t2: h('input', { type: 'time', value: e && e.day ? '10:00' : ts(n), 'aria-label': 'Ende Uhrzeit' }),
      cal: h('select', {}, cals.map((c, i) => h('option', { value: String(i) }, c.name))), repeat: h('select', {}, [['', 'Nie'], ['DAILY', 'Täglich'], ['WEEKLY', 'Wöchentlich'], ['MONTHLY', 'Monatlich'], ['YEARLY', 'Jährlich']].map(([value, t]) => h('option', { value }, t))),
      alarm: h('select', {}, [['', 'Keiner'], ['0', 'Zum Startzeitpunkt'], ['15', '15 Minuten vorher'], ['60', '1 Stunde vorher'], ['1440', '1 Tag vorher']].map(([value, t]) => h('option', { value }, t))), notes: h('textarea', { rows: 3, value: e ? e.notes : '' }) };
    f.d1.addEventListener('change', () => { if (f.d2.value < f.d1.value) f.d2.value = f.d1.value; });
    const sync = () => { f.t1.hidden = f.t2.hidden = f.day.checked; }; sync();
    if (e && e.series) for (const k of ['day', 'd1', 't1', 'd2', 't2']) f[k].disabled = true;
    const row = (l, ...x) => h('label', { class: 'line' }, l, ...x);
    dialog(e ? 'Termin bearbeiten' : 'Neuer Termin', h('div', { class: 'form' }, row('Titel', f.title), row('Ort', f.location), row('Ganztägig', f.day), row('Beginn', f.d1, f.t1), row('Ende', f.d2, f.t2),
      e ? null : [row('Kalender', f.cal), row('Wiederholen', f.repeat), row('Hinweis', f.alarm)], row('Notizen', f.notes), e && e.series ? h('p', { class: 'muted' }, 'Titel, Ort und Notizen gelten für die ganze Serie. Zeiten einer Serie änderst du auf iCloud.com.') : null), [{ text: 'Abbrechen' }, { text: 'Sichern', kind: 'primary', run: async () => {
      const all = f.day.checked, wall = (d, t) => Date.parse(`${d.value}T${all ? '00:00' : t.value}:00Z`), start = wall(f.d1, f.t1), end = wall(f.d2, f.t2) + (all ? DAY : 0);
      if (!(end >= start)) throw new Error('Das Ende liegt vor dem Beginn.');
      const title = f.title.value.trim() || 'Neuer Termin';
      if (!e) {
        const made = Ical.create({ title, location: f.location.value.trim(), notes: f.notes.value.trim(), day: all, start, end, repeat: f.repeat.value, alarm: f.alarm.value });
        await Dav.put(new URL(made.uid + '.ics', cals[+f.cal.value].url).href, 'text/calendar', made.text);
      } else {
        const set = { SUMMARY: 'SUMMARY:' + Lines.esc(title), LOCATION: f.location.value.trim() && 'LOCATION:' + Lines.esc(f.location.value.trim()), DESCRIPTION: f.notes.value.trim() && 'DESCRIPTION:' + Lines.esc(f.notes.value.trim()) };
        // Einzeltermine in UTC schreiben: eindeutig, auch wenn die Datei eine andere Zeitzone mitbringt.
        const time = (name, w) => all ? Ical.line(name, w, true) : Ical.line(name, Ical.toReal(w, Ical.zone), false, 'UTC');
        const moved = all !== e.day || Ical.toReal(start, Ical.zone) !== +e.start || Ical.toReal(end, Ical.zone) !== +e.end;
        if (!e.series && moved) { set.DTSTART = time('DTSTART', start); set.DTEND = time('DTEND', end); }
        await Dav.put(e.item.url, 'text/calendar', Ical.rewrite(e.item.data, { set }), e.item.etag);
      }
      toast('Gesichert'); await this.load();
    } }]);
    f.title.focus();
  }
};
