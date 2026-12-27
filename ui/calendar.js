'use strict';
const DAY = 86400000;
const HOUR = 56, BDAY = { url: 'geburtstage', name: 'Geburtstage', color: '#8e8e93', writable: false, gift: true };
const CalendarView = {
  cals: [], hidden: new Set(JSON.parse(localStorage.getItem('kalender-aus') || '[]')), mode: localStorage.getItem('kalender-ansicht') || 'month', cursor: new Date(), events: [], births: null, months: new Map(), month: '', loaded: 0, token: 0, drag: null, picked: null, clip: null, timer: null,
  async show(app) {
    this.side = h('nav', { class: 'side', 'aria-label': 'Kalender' });
    this.title = h('h1', {}); this.grid = h('div', { class: 'grid' }); this.agenda = h('div', { class: 'agenda' }); this.leafBox = h('div', { class: 'leaf' }); this.leafKey = ''; this.bindTurning(this.grid);
    this.modes = h('div', { class: 'seg', role: 'group', 'aria-label': 'Ansicht' }, [['day', 'Tag'], ['two', '2 Tage'], ['week', 'Woche'], ['month', 'Monat'], ['year', 'Jahr']].map(([m, t]) => h('button', { type: 'button', 'data-mode': m, onclick: guard(() => { this.setMode(m); return this.look(); }) }, t)));
    this.strip = h('div', { class: 'strip', role: 'group', 'aria-label': 'Woche' });
    app.replaceChildren(this.side, h('section', { class: 'cal' }, h('header', {}, iconButton('back', 'Kalenderliste', () => pane(0), { class: 'ib phone' }), sideToggle('back'), this.title,
      iconButton('back', 'Zurück blättern', guard(() => this.step(-1)), { class: 'ib turn' }), h('button', { type: 'button', class: 'pill', onclick: guard(() => { this.cursor = new Date(); return this.look(); }) }, 'Heute'), iconButton('next', 'Weiter blättern', guard(() => this.step(1)), { class: 'ib turn' }), iconButton('search', 'Termine suchen', () => this.openFind()),
      iconButton('plus', 'Neuer Termin', () => this.edit(null, this.cursor))), this.modes, this.strip, this.grid, this.agenda, this.buildFind()));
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
    } }), c.gift ? icon('gift') : c.star && icon('star'), h('span', {}, c.name));
    this.side.replaceChildren(grip('side'), h('header', {}, sideToggle('desk'), h('i', { class: 'gap' }), h('button', { type: 'button', class: 'pill phone', onclick: () => pane(1) }, 'Fertig'), viewMenu(() => { this.loaded = 0; return this.resume(); }, () => this.options())),
      h('div', { class: 'rows' }, h('div', { class: 'section' }, h('h2', {}, 'Kalender')), this.cals.map(item), this.births && this.births.length || this.hasHolidays() ? h('h3', { class: 'sub' }, 'Andere') : null, this.births && this.births.length ? item(BDAY) : null, this.hasHolidays() ? item(HOLIDAYS) : null), this.leafBox);
  },
  step(n) { this.picked = null; const c = this.cursor; if (this.mode === 'year') { this.cursor = new Date(c.getFullYear() + n, c.getMonth(), 1); return this.look(); } const d = { day: 1, two: 2, week: 7 }[this.mode]; this.cursor = d ? new Date(c.getFullYear(), c.getMonth(), c.getDate() + d * n) : new Date(c.getFullYear(), c.getMonth() + n, 1); return this.look(); },
  range(mode = this.mode) {
    const c = this.cursor, week = mode === 'week', first = week ? c : new Date(c.getFullYear(), c.getMonth(), 1);
    const from = new Date(first.getFullYear(), first.getMonth(), first.getDate() - (first.getDay() + 6) % 7);
    const days = week ? 7 : Math.ceil((new Date(c.getFullYear(), c.getMonth() + 1, 0).getDate() + (first.getDay() + 6) % 7) / 7) * 7;
    // Ein Tag mehr: „2 Tage“ reicht am Monatsende ueber das Blatt hinaus.
    return [from, new Date(from.getFullYear(), from.getMonth(), from.getDate() + days + 1), days];
  },
  // Blaettern und Umschalten: Innerhalb eines Monats ist alles schon da.
  look() { if (this.month === (this.mode === 'year' ? 'y' + this.cursor.getFullYear() : this.key()) && Date.now() - this.loaded < 60000) { this.draw(); return; } return this.load(true); },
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
  async load(turning) {
    if (!turning) this.allAt = 0; // nach Aenderungen sucht die Suche neu
    if (this.mode === 'year') return this.loadYear();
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
  on(day) { const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1); return [...this.birthsOn(day), ...this.holidaysOn(day), ...this.events.filter(e => !this.hidden.has(e.cal.url) && e.start < next && (e.end > day || +e.start >= +day))]; },
  time: d => d.toLocaleTimeString('de', { hour: '2-digit', minute: '2-digit' }),
  own: e => e.cal.writable && !e.people,
  movable: e => e.cal.writable && !e.people && !e.series,
  // roomy: Spalten mit Platz zeigen unter dem Titel den Ort oder die Uhrzeit, wie auf dem iPhone.
  chip(e, day, roomy) {
    const el = h('button', { type: 'button', class: 'ev' + (e.day ? ' full' : '') + (this.picked === e ? ' on' : ''), style: `--c:${e.cal.color}`, title: e.title, onclick: x => { x.stopPropagation(); this.details(e); }, ondblclick: x => x.stopPropagation(),
      oncontextmenu: x => { x.preventDefault(); x.stopPropagation(); this.menu(e, x.clientX, x.clientY); }, draggable: this.movable(e) && !touch(),
      ondragstart: x => { this.drag = { e, day, dy: x.clientY - x.currentTarget.getBoundingClientRect().top }; x.dataTransfer.effectAllowed = 'move'; x.dataTransfer.setData('text/plain', e.title); }, ondragend: () => { this.drag = null; } },
    e.cal.gift ? icon('gift') : e.cal.star ? icon('star') : !roomy && !e.day && e.start >= day ? h('time', {}, this.time(e.start)) : null, h('span', {}, e.title),
      roomy ? h('small', {}, icon(e.location ? 'pin' : 'clock'), h('span', {}, e.location ? Maps.query(e.location) : this.time(e.start) + ' – ' + this.time(e.end))) : null);
    longPress(el, (x, y) => this.menu(e, x, y));
    return el;
  },
  menu(e, x, y) {
    const can = this.own(e), hold = cut => () => { this.clip = { e, cut }; toast((cut ? 'Ausgeschnitten' : 'Kopiert') + (touch() ? ': Lange auf eine freie Stelle drücken' : ': Rechtsklick auf eine freie Stelle') + ' und „Einsetzen“ wählen'); };
    openMenu(x, y, [{ icon: 'select', text: 'Details anzeigen', run: () => this.details(e) }, can && { icon: 'compose', text: 'Bearbeiten …', run: () => this.edit(e) }, null,
      this.movable(e) && { icon: 'cut', text: 'Ausschneiden', run: hold(true) }, can && { icon: 'copy', text: 'Kopieren', run: hold(false) }, can && { icon: 'layers', text: 'Duplizieren', run: () => this.paste({ e }, e.start) },
      e.location && { icon: Maps.link(e.location) ? 'link' : 'pin', text: Maps.label(e.location), run: () => Maps.open(e.location) }, ...(can ? [null, { icon: 'trash', text: 'Löschen …', danger: true, run: () => this.remove(e) }] : [])].filter(i => i !== false && i !== ''));
  },
  emptyMenu(x, day, exact) {
    x.preventDefault(); if (document.querySelector('dialog,.menu')) return; const c = this.clip;
    if (exact && touch() && !c) return this.edit(null, day, true); // wie auf dem iPhone: langes Druecken legt sofort einen Termin an
    const at = c && new Date(day.getFullYear(), day.getMonth(), day.getDate(), exact && !c.e.day ? day.getHours() : c.e.start.getHours(), exact && !c.e.day ? 0 : c.e.start.getMinutes());
    openMenu(x.clientX, x.clientY, [{ icon: 'plus', text: 'Neuer Termin …', run: () => this.edit(null, day, exact) }, c && { icon: 'paste', text: `„${c.e.title}“ einsetzen`, run: () => this.paste(c, at) }].filter(Boolean));
  },
  async paste(c, start) {
    if (c.cut) { await this.move(c.e, start); this.clip = null; return; }
    const made = Ical.copy(c.e.item.data, this.times(c.e, start), c.e.rid);
    await Dav.put(new URL(made.uid + '.ics', c.e.cal.url).href, 'text/calendar', made.text);
    toast(+start === +c.e.start ? 'Dupliziert' : 'Eingesetzt'); await this.load();
  },
  // Ziel fuer das Ziehen von Terminen. at(event) liefert den neuen Beginn.
  target(el, at) {
    el.addEventListener('dragover', x => { if (this.drag) { x.preventDefault(); x.dataTransfer.dropEffect = 'move'; el.classList.add('drop'); } });
    el.addEventListener('dragleave', x => { if (!el.contains(x.relatedTarget)) el.classList.remove('drop'); });
    el.addEventListener('drop', guard(async x => { x.preventDefault(); el.classList.remove('drop'); const d = this.drag; this.drag = null; if (d) await this.move(d.e, at(x, d)); }));
    return el;
  },
  // Verschiebt um ganze Tage: Uhrzeit bleibt.
  shift(d, day) { const s = d.e.start, n = Math.round((Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) - Date.UTC(d.day.getFullYear(), d.day.getMonth(), d.day.getDate())) / DAY); return new Date(s.getFullYear(), s.getMonth(), s.getDate() + n, s.getHours(), s.getMinutes(), s.getSeconds()); },
  times(e, start, end) {
    const wall = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return e.day ? { DTSTART: Ical.line('DTSTART', wall(start), true), DTEND: Ical.line('DTEND', wall(start) + wall(e.end) - wall(e.start), true) }
      : { DTSTART: Ical.line('DTSTART', +start, false, 'UTC'), DTEND: Ical.line('DTEND', +(end || +start + (e.end - e.start)), false, 'UTC') };
  },
  // end nur, wenn sich am Rand gezogen die Dauer aendert.
  async move(e, start, end) {
    if (+start === +e.start && (!end || +end === +e.end) || !this.movable(e)) return;
    const set = this.times(e, start, end);
    this.grid.classList.add('busy');
    try { await Dav.put(e.item.url, 'text/calendar', Ical.rewrite(e.item.data, { set }), e.item.etag); toast(end ? `Geändert auf ${this.time(start)} – ${this.time(end)}` : 'Verschoben auf ' + start.toLocaleDateString('de', { weekday: 'short', day: 'numeric', month: 'long' }) + (e.day ? '' : ', ' + this.time(start))); } finally { await this.load(); }
  },
  draw() {
    this.drawLeaf(); const [from, , days] = this.range(), c = this.cursor, today = new Date().toDateString(), at = i => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    this.title.replaceChildren(...(this.mode === 'year' ? [h('b', {}, String(c.getFullYear()))] : [h('b', { class: 'lang' }, c.toLocaleDateString('de', { month: 'long' })), h('b', { class: 'kurz' }, c.toLocaleDateString('de', { month: 'short' })), ' ' + c.getFullYear()]));
    for (const b of this.modes.children) b.setAttribute('aria-pressed', String(b.dataset.mode === this.mode));
    const old = this.grid.querySelector('.wbody'), top = old && this.grid.dataset.mode === this.mode ? old.scrollTop : (c.toDateString() === today ? Math.max(0, new Date().getHours() - 4) : 7) * HOUR;
    this.grid.dataset.mode = this.mode; this.grid.className = `grid ${this.mode === 'day' ? 'oneday' : this.mode === 'two' ? 'pair' : this.mode}` + (this.grid.classList.contains('busy') ? ' busy' : '');
    if (this.mode === 'week') this.grid.replaceChildren(...this.hours(Array.from({ length: 7 }, (_, i) => at(i)), today));
    else if (this.mode === 'two') this.grid.replaceChildren(...this.hours([0, 1].map(n => new Date(c.getFullYear(), c.getMonth(), c.getDate() + n)), today));
    else if (this.mode === 'day') this.drawDay(at, days, today);
    else if (this.mode === 'year') this.drawYear(today);
    else {
      this.grid.style.gridTemplateRows = `34px repeat(${days / 7},minmax(0,1fr))`;
      this.grid.replaceChildren(...['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d, i) => h('div', { class: 'wd' + (new Date().getMonth() === c.getMonth() && new Date().getFullYear() === c.getFullYear() && (new Date().getDay() + 6) % 7 === i ? ' now' : '') }, d)), ...Array.from({ length: days }, (_, i) => {
        const d = at(i), list = this.on(d);
        return this.target(h('div', { class: 'day' + (d.getMonth() !== c.getMonth() ? ' out' : '') + (i % 7 > 4 ? ' end' : '') + (d.toDateString() === today ? ' today' : '') + (d.toDateString() === c.toDateString() ? ' sel' : ''), onclick: () => { this.cursor = d; if (d.getMonth() === c.getMonth()) { for (const x of this.grid.querySelectorAll('.sel')) x.classList.remove('sel'); this.grid.children[i + 7].classList.add('sel'); this.drawAgenda(); } else guard(() => this.look())(); }, ondblclick: () => this.edit(null, d), oncontextmenu: x => this.emptyMenu(x, d) },
          h('button', { type: 'button', class: 'num', 'aria-label': d.toLocaleDateString('de', { dateStyle: 'full' }) + `, ${list.length} Termine`, ondblclick: x => { x.stopPropagation(); guard(() => this.openDay(d, 'day'))(); } }, String(d.getDate())), i % 7 === 0 && Pref.get('kalender-kw', false) ? h('i', { class: 'kw' }, 'KW ' + this.weekNo(d)) : null, list.slice(0, list.length > 4 ? 3 : 4).map(e => this.chip(e, d)), list.length > 4 ? h('button', { type: 'button', class: 'more', onclick: x => { x.stopPropagation(); guard(() => this.openDay(d, 'day'))(); } }, `+${list.length - 3} weitere`) : null,
          h('span', { class: 'dots' }, list.slice(0, 4).map(e => h('i', { style: `background:${e.cal.color}` })))), (x, g) => this.shift(g, d));
      }));
    }
    const body = this.grid.querySelector('.wbody'); if (body) { body.scrollTop = top; this.now(); }
    if (this.mode !== 'month') this.grid.style.gridTemplateRows = '';
    this.drawAgenda(); this.drawStrip();
  },
  // Wochenleiste auf dem Handy ueber „Tag“ und „2 Tage“
  drawStrip() {
    const c = this.cursor, monday = c.getDate() - (c.getDay() + 6) % 7, today = new Date().toDateString(), wide = this.mode === 'two';
    this.strip.hidden = this.mode !== 'day' && !wide;
    this.strip.replaceChildren(...'MDMDFSS'.split('').map((l, i) => {
      const d = new Date(c.getFullYear(), c.getMonth(), monday + i), first = d.toDateString() === c.toDateString(), second = wide && d.getDate() === new Date(c.getFullYear(), c.getMonth(), c.getDate() + 1).getDate();
      return h('button', { type: 'button', class: (first ? 'first' : '') + (wide && first && i < 6 ? ' span' : '') + (second ? ' second' : '') + (d.toDateString() === today ? ' today' : '') + (i > 4 ? ' end' : ''), 'aria-label': d.toLocaleDateString('de', { dateStyle: 'full' }), 'aria-pressed': String(first), onclick: guard(() => { this.cursor = d; this.picked = null; return this.look(); }) }, h('small', {}, l), h('b', {}, String(d.getDate())));
    }));
  },
  drawAgenda() {
    const c = this.cursor, list = this.on(new Date(c.getFullYear(), c.getMonth(), c.getDate()));
    this.agenda.hidden = this.mode !== 'month';
    this.agenda.replaceChildren(h('h2', {}, c.toLocaleDateString('de', { weekday: 'long', day: 'numeric', month: 'long' })), ...(list.length ? list.map(e => h('button', { type: 'button', class: 'item', style: `--c:${e.cal.color}`, onclick: () => this.details(e) }, h('time', {}, e.day ? 'ganztägig' : this.time(e.start)), h('span', {}, h('strong', {}, e.title), e.location ? h('small', {}, e.location) : null))) : [h('p', { class: 'muted' }, 'Keine Termine')]));
  },
  weekNo(d) { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + 3 - (d.getDay() + 6) % 7)); return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / DAY + 1) / 7); },
  // Stundenraster fuer einen oder mehrere Tage
  hours(dates, today) {
    const cols = `grid-template-columns:72px repeat(${dates.length},minmax(0,1fr))`;
    const head = h('div', { class: 'whead', style: cols }, dates.length > 1 ? [h('span', { class: 'week-no' }, 'KW ' + this.weekNo(dates[0])), dates.map(d => h('button', { type: 'button', class: 'dayname' + (d.toDateString() === today ? ' today' : ''), title: 'Tag anzeigen', onclick: guard(() => this.openDay(d, 'day')) }, dates.length === 2 ? h('span', {}, d.toLocaleDateString('de', { weekday: 'short' }).replace('.', '') + ' – ' + d.toLocaleDateString('de', { day: 'numeric', month: 'short' })) : [h('b', {}, String(d.getDate())), ' ' + d.toLocaleDateString('de', { weekday: 'short' }).replace('.', '')]))] : null,
      h('span', { class: 'allday' }, 'Ganztägig'), dates.map(d => this.target(h('div', { class: 'whole', ondblclick: () => this.edit(null, d), oncontextmenu: x => this.emptyMenu(x, d) }, this.on(d).filter(e => e.day).map(e => this.chip(e, d))), (x, g) => this.shift(g, d))));
    const columns = dates.map(d => {
      const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      const hour = x => new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.min(23, Math.max(0, Math.floor((x.clientY - col.getBoundingClientRect().top) / HOUR))));
      const create = x => { if (x.target === col) this.edit(null, hour(x), true); };
      const col = h('div', { class: 'col' + (d.getDay() % 6 ? '' : ' end'), 'data-day': d.toDateString(), ondblclick: create, oncontextmenu: x => { if (x.target === col) this.emptyMenu(x, hour(x), true); } });
      longPress(col, (clientX, clientY, el) => { if (el === col) { const x = { clientX, clientY, preventDefault() {} }; this.emptyMenu(x, hour(x), true); } });
      // Ganztaegige Termine bleiben ganztaegig: im Raster nur den Tag uebernehmen. Uhrzeiten auf Viertelstunden runden.
      this.target(col, (x, g) => g.e.day ? this.shift(g, d) : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, Math.min(95, Math.max(0, Math.round((x.clientY - g.dy - col.getBoundingClientRect().top) / HOUR * 4))) * 15));
      const lanes = [], placed = this.on(d).filter(e => !e.day).map(e => { const s = Math.max(e.start, d), n = Math.max(s + 20 * 60000, Math.min(e.end, next)); let l = lanes.findIndex(x => x <= s); if (l < 0) l = lanes.push(0) - 1; lanes[l] = n; return { e, s, n, l }; });
      for (const p of placed) {
        const m = t => { const x = new Date(t); return t >= +next ? 1440 : x.getHours() * 60 + x.getMinutes(); }, long = (m(p.n) - m(p.s)) * HOUR / 60, b = this.chip(p.e, d, dates.length < 3 && long >= 40);
        b.style.cssText += `;top:${m(p.s) * HOUR / 60}px;height:${Math.max(18, long - 2)}px;left:${p.l * 100 / lanes.length}%;width:calc(${100 / lanes.length}% - 3px)`;
        if (!touch() && this.movable(p.e)) this.edges(b, p.e, d, next);
        col.append(b);
      }
      return col;
    });
    return [head, h('div', { class: 'wbody', style: cols }, h('div', { class: 'hours' }, Array.from({ length: 24 }, (_, i) => h('span', {}, i ? String(i).padStart(2, '0') + ' Uhr' : ''))), columns)];
  },
  // Oben oder unten am Termin ziehen aendert Beginn oder Ende, in Viertelstunden.
  edges(b, e, d, next) {
    for (const top of [true, false]) {
      if (top ? e.start < d : e.end > next) continue; // reicht in einen anderen Tag
      let from = null, value = null;
      const el = h('i', { class: 'edge ' + (top ? 'top' : 'bottom'), title: top ? 'Ziehen ändert den Beginn' : 'Ziehen ändert das Ende',
        onpointerdown: x => { if (x.button) return; x.stopPropagation(); b.draggable = false; el.setPointerCapture(x.pointerId); from = x.clientY; value = null; },
        onpointermove: x => {
          if (from === null) return;
          const wall = v => +v >= +next ? 1440 : +v <= +d ? 0 : v.getHours() * 60 + v.getMinutes(); // Wandzeit, auch am Tag der Zeitumstellung
          const base = top ? e.start : e.end, mins = Math.round((wall(base) + (x.clientY - from) / HOUR * 60) / 15) * 15;
          let t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, Math.max(0, Math.min(1440, mins)));
          if (Math.abs(x.clientY - from) < 4) t = base; else if (top) t = new Date(Math.min(t, +e.end - 900000)); else t = new Date(Math.max(t, +e.start + 900000));
          value = t; const s = top ? t : e.start, n = top ? e.end : t, y = wall(s) * HOUR / 60, end = wall(n) * HOUR / 60;
          b.style.top = y + 'px'; b.style.height = Math.max(18, end - y - 2) + 'px'; if (+t !== +base) { b.classList.add('pull'); b.dataset.time = this.time(s) + ' – ' + this.time(n); }
        },
        onpointerup: guard(async () => { if (from === null) return; const t = value; from = null; b.draggable = true; b.classList.remove('pull'); if (t && +t !== +(top ? e.start : e.end)) await this.move(e, top ? t : e.start, top ? e.end : t); }),
        onpointercancel: () => { from = null; b.draggable = true; this.draw(); }, onclick: x => { if (b.dataset.time) { x.stopPropagation(); delete b.dataset.time; } } });
      b.append(el);
    }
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
    return h('div', {}, row('Wann', when), row('Kalender', e.cal.name), row('Ort', e.location && h('button', { type: 'button', class: 'link', title: Maps.label(e.location), onclick: guard(() => Maps.open(e.location)) }, e.location)), row('URL', e.url && (/^https?:/i.test(e.url) ? h('button', { type: 'button', class: 'link', onclick: guard(() => Native.call('open', { url: e.url })) }, e.url) : e.url)), row('Notizen', e.notes), e.series && row('Serie', 'Dieser Termin wiederholt sich.'),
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
    const LEAD = [['', 'Ohne'], ['0', 'Zum Startzeitpunkt'], ['5', '5 Minuten vorher'], ['15', '15 Minuten vorher'], ['30', '30 Minuten vorher'], ['60', '1 Stunde vorher'], ['120', '2 Stunden vorher'], ['1440', '1 Tag vorher'], ['2880', '2 Tage vorher'], ['10080', '1 Woche vorher']];
    const pick = (label, list, more = {}) => h('select', { 'aria-label': label, ...more }, list.map(([value, t]) => h('option', { value }, t)));
    const f = { title: h('input', { value: e ? e.title : '', placeholder: 'Titel', 'aria-label': 'Titel' }), location: h('input', { value: e ? e.location : '', placeholder: 'Standort oder Videoanruf', 'aria-label': 'Ort', autocomplete: 'off' }), day: h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: !!e && e.day, onchange: () => sync() }),
      d1: h('input', { type: 'date', value: ds(s), 'aria-label': 'Beginn Datum' }), t1: h('input', { type: 'time', value: e && e.day ? '09:00' : ts(s), 'aria-label': 'Beginn Uhrzeit' }), d2: h('input', { type: 'date', value: ds(n), 'aria-label': 'Ende Datum' }), t2: h('input', { type: 'time', value: e && e.day ? '10:00' : ts(n), 'aria-label': 'Ende Uhrzeit' }),
      cal: pick('Kalender', cals.map((c, i) => [String(i), c.name]), { onchange: () => tint() }), repeat: pick('Wiederholung', [['', 'Nie'], ['DAILY', 'Täglich'], ['WEEKLY', 'Wöchentlich'], ['MONTHLY', 'Monatlich'], ['YEARLY', 'Jährlich']]),
      alarm: pick('Hinweis', LEAD), alarm2: pick('2. Hinweis', LEAD), notes: h('textarea', { rows: 3, value: e ? e.notes : '', placeholder: 'Notizen', 'aria-label': 'Notizen' }), url: h('input', { type: 'text', inputMode: 'url', value: e ? e.url : '', placeholder: 'URL', 'aria-label': 'URL', autocapitalize: 'off' }) };
    // Eingabefelder verschlucken Zeilenumbrueche: einen unveraenderten Ort genau so lassen, wie er war.
    const shown = f.location.value, place = () => e && f.location.value === shown ? e.location : f.location.value.trim();
    f.d1.addEventListener('change', () => { if (f.d2.value < f.d1.value) f.d2.value = f.d1.value; });
    const sync = () => { f.t1.hidden = f.t2.hidden = f.day.checked; }; sync();
    if (e && e.series) for (const k of ['day', 'd1', 't1', 'd2', 't2']) f[k].disabled = true;
    const line = (label, ...x) => h('label', { class: 'line' }, h('span', {}, label), ...x), dates = (label, ...x) => h('div', { class: 'line' }, h('span', {}, label), ...x), box = (...x) => h('div', { class: 'box' }, ...x), sign = (i, el) => h('label', { class: 'line' }, icon(i), el);
    const hints = h('div', { class: 'hints', hidden: true }), map = h('button', { type: 'button', class: 'line link', onclick: guard(() => Maps.open(place())) }), first = h('div', { class: 'when' }, box(sign('compose', f.title)), box(dates('Start', f.d1, f.t1), dates('Ende', f.d2, f.t2), line('Ganztägig', f.day), e ? null : line('Wiederholung', f.repeat)));
    const tint = () => first.style.setProperty('--c', (e ? e.cal : cals[+f.cal.value]).color); tint();
    // Vorschlaege: zuletzt benutzte Orte und Adressen aus den Kontakten, alles vom eigenen Geraet.
    const known = this.places(), suggest = () => {
      const q = f.location.value.trim().toLowerCase(), hit = known.filter(x => q !== x.value.toLowerCase() && (x.name + ' ' + x.value).toLowerCase().includes(q)).slice(0, 6);
      map.hidden = !q; map.replaceChildren(icon(Maps.link(f.location.value) ? 'link' : 'pin'), Maps.label(f.location.value));
      hints.hidden = !hit.length || document.activeElement !== f.location;
      hints.replaceChildren(...hit.map(x => h('button', { type: 'button', onpointerdown: v => v.preventDefault(), onclick: () => { f.location.value = x.value; f.location.blur(); suggest(); } }, h('i', {}, icon('pin')), h('span', {}, x.name || x.value, x.name ? h('small', {}, x.value) : null))));
    };
    f.location.addEventListener('focus', suggest); f.location.addEventListener('input', suggest); f.location.addEventListener('blur', () => { hints.hidden = true; });
    const body = h('div', { class: 'event' }, first, h('h3', {}, 'Ort'), box(sign('pin', f.location), hints, map),
      e ? null : [h('h3', {}, 'Optionen'), box(line([icon('cal'), 'Kalender'], f.cal)), box(line([icon('bell'), 'Hinweis'], f.alarm), line([icon('bell'), 'Hinweis'], f.alarm2))],
      h('h3', {}, 'Details'), box(sign('notes', f.notes), sign('link', f.url)), e && e.series ? h('p', { class: 'muted' }, 'Titel, Ort, Notizen und URL gelten für die ganze Serie. Zeiten einer Serie änderst du auf iCloud.com.') : null);
    // Platzhalter im Raster, solange das Formular offen ist.
    const col = !e && exact && this.grid.querySelector(`[data-day="${s.toDateString()}"]`), ghost = col && h('div', { class: 'ev draft', style: `--c:${cals[0].color};top:${s.getHours() * HOUR}px;height:${HOUR - 2}px` }, h('span', {}, 'Neuer Termin'));
    if (ghost) { col.append(ghost); body.addEventListener('closed', () => ghost.remove()); }
    dialog(e ? 'Termin bearbeiten' : 'Neuer Termin', body, [{ text: 'Abbrechen' }, { text: 'Sichern', kind: 'primary', run: async () => {
      const all = f.day.checked, wall = (d, t) => Date.parse(`${d.value}T${all ? '00:00' : t.value}:00Z`), start = wall(f.d1, f.t1), end = wall(f.d2, f.t2) + (all ? DAY : 0);
      if (!(end >= start)) throw new Error('Das Ende liegt vor dem Beginn.');
      const title = f.title.value.trim() || 'Neuer Termin', location = place(), notes = f.notes.value.trim(), site = f.url.value.trim(), url = !site || /^[a-z][\w+.-]*:/i.test(site) ? site : 'https://' + site;
      if (/\s/.test(url)) throw new Error('Die URL darf keine Leerzeichen enthalten.');
      if (!e) {
        const made = Ical.create({ title, location, notes, url, day: all, start, end, repeat: f.repeat.value, alarms: [f.alarm.value, f.alarm2.value].filter(Boolean) });
        await Dav.put(new URL(made.uid + '.ics', cals[+f.cal.value].url).href, 'text/calendar', made.text);
      } else {
        const set = { SUMMARY: 'SUMMARY:' + Lines.esc(title), LOCATION: location && 'LOCATION:' + Lines.esc(location), DESCRIPTION: notes && 'DESCRIPTION:' + Lines.esc(notes) };
        if (location !== e.location) set['X-APPLE-STRUCTURED-LOCATION'] = ''; // sonst zeigt das iPhone weiter die alte Stelle auf der Karte
        if (url !== e.url) set.URL = url && 'URL;VALUE=URI:' + url;
        // Einzeltermine in UTC schreiben: eindeutig, auch wenn die Datei eine andere Zeitzone mitbringt.
        const time = (name, w) => all ? Ical.line(name, w, true) : Ical.line(name, Ical.toReal(w, Ical.zone), false, 'UTC');
        const moved = all !== e.day || Ical.toReal(start, Ical.zone) !== +e.start || Ical.toReal(end, Ical.zone) !== +e.end;
        if (!e.series && moved) { set.DTSTART = time('DTSTART', start); set.DTEND = time('DTEND', end); }
        await Dav.put(e.item.url, 'text/calendar', Ical.rewrite(e.item.data, { set }), e.item.etag);
      }
      toast('Gesichert'); await this.load();
    } }], null, true);
    suggest(); hints.hidden = true; f.title.focus();
  },
  places() {
    const last = new Map(), all = new Map();
    for (const items of this.months.values()) for (const list of Object.values(items)) for (const i of list) if (/^LOCATION/m.test(i.data)) for (const x of Ical.events(i.data)) if (x.location) { const v = Maps.link(x.location) ? x.location : Maps.query(x.location); last.set(v, Math.max(last.get(v) || 0, x.start.wall)); }
    for (const [value] of [...last].sort((a, b) => b[1] - a[1])) all.set(value.toLowerCase(), { name: '', value });
    for (const a of Book.addresses()) all.set(a.value.toLowerCase(), a);
    return [...all.values()];
  }
};
