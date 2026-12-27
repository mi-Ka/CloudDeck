'use strict';
const DAY = 86400000;
const CalendarView = {
  root: 1, cals: [], hidden: new Set(JSON.parse(localStorage.getItem('kalender-aus') || '[]')), mode: localStorage.getItem('kalender-ansicht') || 'month', cursor: new Date(), events: [], token: 0,
  async show(app) {
    this.side = h('nav', { class: 'side', 'aria-label': 'Kalender' });
    this.title = h('h1', {}); this.grid = h('div', { class: 'grid' }); this.agenda = h('div', { class: 'agenda' });
    this.modes = h('div', { class: 'seg', role: 'group', 'aria-label': 'Ansicht' }, [['week', 'Woche'], ['month', 'Monat']].map(([m, t]) => h('button', { type: 'button', 'data-mode': m, onclick: guard(() => { this.mode = m; localStorage.setItem('kalender-ansicht', m); return this.load(); }) }, t)));
    app.replaceChildren(this.side, h('section', { class: 'cal' }, h('header', {}, iconButton('back', 'Kalenderliste', () => pane(0), { class: 'ib phone' }), this.title, this.modes,
      iconButton('back', 'Zurück blättern', guard(() => this.step(-1))), h('button', { type: 'button', class: 'pill', onclick: guard(() => { this.cursor = new Date(); return this.load(); }) }, 'Heute'), iconButton('next', 'Weiter blättern', guard(() => this.step(1))),
      iconButton('refresh', 'Aktualisieren', guard(() => this.load())), iconButton('plus', 'Neuer Termin', () => this.edit(null, this.cursor))), this.grid, this.agenda));
    pane(1);
    this.grid.replaceChildren(spinner());
    this.cals = await Dav.calendars();
    this.drawSide();
    await this.load();
  },
  drawSide() {
    this.side.replaceChildren(h('header', {}, h('h1', {}, 'Kalender'), webButton(), accountButton()), h('div', { class: 'rows' }, this.cals.map(c => h('label', { class: 'nav' }, h('input', { type: 'checkbox', checked: !this.hidden.has(c.url), style: `accent-color:${c.color}`, onchange: e => {
      if (e.target.checked) this.hidden.delete(c.url); else this.hidden.add(c.url);
      localStorage.setItem('kalender-aus', JSON.stringify([...this.hidden])); this.draw();
    } }), h('span', {}, c.name)))));
  },
  step(n) { const c = this.cursor; this.cursor = this.mode === 'week' ? new Date(c.getFullYear(), c.getMonth(), c.getDate() + 7 * n) : new Date(c.getFullYear(), c.getMonth() + n, 1); return this.load(); },
  range() {
    const c = this.cursor, first = this.mode === 'week' ? c : new Date(c.getFullYear(), c.getMonth(), 1);
    const from = new Date(first.getFullYear(), first.getMonth(), first.getDate() - (first.getDay() + 6) % 7);
    return [from, new Date(from.getFullYear(), from.getMonth(), from.getDate() + (this.mode === 'week' ? 7 : 42))];
  },
  async load() {
    const token = ++this.token, [from, to] = this.range();
    this.events = []; this.draw(); this.grid.classList.add('busy');
    const failed = [];
    const lists = await Promise.all(this.cals.map(async cal => { try { return (await Dav.events(cal, from, to)).flatMap(i => Ical.instances(i, from, to).map(e => ({ ...e, cal }))); } catch (e) { if (e.login) throw e; failed.push(cal.name + ': ' + e.message); return []; } }));
    if (token !== this.token) return;
    this.events = lists.flat().sort((a, b) => b.day - a.day || a.start - b.start);
    this.grid.classList.remove('busy'); this.draw();
    if (failed.length) toast('Nicht geladen – ' + failed.join('; '), true);
  },
  on(day) { const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1); return this.events.filter(e => !this.hidden.has(e.cal.url) && e.start < next && (e.end > day || +e.start >= +day)); },
  time: d => d.toLocaleTimeString('de', { hour: '2-digit', minute: '2-digit' }),
  chip(e, day) { return h('button', { type: 'button', class: 'ev' + (e.day ? ' full' : ''), style: `--c:${e.cal.color}`, title: e.title, onclick: x => { x.stopPropagation(); this.details(e); } }, !e.day && e.start >= day ? h('time', {}, this.time(e.start)) : null, h('span', {}, e.title)); },
  draw() {
    const [from] = this.range(), c = this.cursor, today = new Date().toDateString(), at = i => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    this.title.textContent = c.toLocaleDateString('de', { month: 'long', year: 'numeric' });
    for (const b of this.modes.children) b.setAttribute('aria-pressed', String(b.dataset.mode === this.mode));
    this.grid.classList.toggle('week', this.mode === 'week'); this.grid.classList.toggle('month', this.mode !== 'week');
    if (this.mode === 'week') this.drawWeek(at, today); else {
      this.grid.replaceChildren(...['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => h('div', { class: 'wd' }, d)), ...Array.from({ length: 42 }, (_, i) => {
        const d = at(i), list = this.on(d);
        return h('div', { class: 'day' + (d.getMonth() !== c.getMonth() ? ' out' : '') + (d.toDateString() === today ? ' today' : '') + (d.toDateString() === c.toDateString() ? ' sel' : ''), onclick: () => { this.cursor = d; if (d.getMonth() === c.getMonth()) this.draw(); else guard(() => this.load())(); }, ondblclick: () => this.edit(null, d) },
          h('button', { type: 'button', class: 'num', 'aria-label': d.toLocaleDateString('de', { dateStyle: 'full' }) + `, ${list.length} Termine` }, String(d.getDate())), list.slice(0, list.length > 4 ? 3 : 4).map(e => this.chip(e, d)), list.length > 4 ? h('small', { class: 'more' }, `+${list.length - 3} weitere`) : null,
          h('span', { class: 'dots' }, list.slice(0, 4).map(e => h('i', { style: `background:${e.cal.color}` }))));
      }));
    }
    const list = this.on(new Date(c.getFullYear(), c.getMonth(), c.getDate()));
    this.agenda.replaceChildren(h('h2', {}, c.toLocaleDateString('de', { weekday: 'long', day: 'numeric', month: 'long' })), ...(list.length ? list.map(e => h('button', { type: 'button', class: 'item', style: `--c:${e.cal.color}`, onclick: () => this.details(e) }, h('time', {}, e.day ? 'ganztägig' : this.time(e.start)), h('span', {}, h('strong', {}, e.title), e.location ? h('small', {}, e.location) : null))) : [h('p', { class: 'muted' }, 'Keine Termine')]));
  },
  drawWeek(at, today) {
    const head = h('div', { class: 'whead' }, h('span'), Array.from({ length: 7 }, (_, i) => { const d = at(i); return h('div', { class: d.toDateString() === today ? 'today' : '' }, h('span', {}, d.toLocaleDateString('de', { weekday: 'short' }) + ' '), h('b', {}, String(d.getDate())), this.on(d).filter(e => e.day).map(e => this.chip(e, d))); }));
    const hours = h('div', { class: 'hours' }, Array.from({ length: 24 }, (_, i) => h('span', {}, i ? `${i}:00` : '')));
    const cols = Array.from({ length: 7 }, (_, i) => {
      const d = at(i), next = at(i + 1), col = h('div', { class: 'col', onclick: e => { if (e.target === col) { const t = new Date(d); t.setHours(Math.floor(e.offsetY / 48)); this.edit(null, t, true); } } });
      const list = this.on(d).filter(e => !e.day), lanes = [];
      const placed = list.map(e => { const s = Math.max(e.start, d), n = Math.max(s + 20 * 60000, Math.min(e.end, next)); let l = lanes.findIndex(x => x <= s); if (l < 0) l = lanes.push(0) - 1; lanes[l] = n; return { e, s, n, l }; });
      for (const p of placed) {
        const m = t => { const x = new Date(t); return t >= +next ? 1440 : x.getHours() * 60 + x.getMinutes(); }, b = this.chip(p.e, d);
        b.style.cssText += `;top:${m(p.s) * 0.8}px;height:${Math.max(18, (m(p.n) - m(p.s)) * 0.8 - 2)}px;left:${p.l * 100 / lanes.length}%;width:calc(${100 / lanes.length}% - 3px)`;
        col.append(b);
      }
      return col;
    });
    const body = h('div', { class: 'wbody' }, hours, cols);
    this.grid.replaceChildren(head, body);
    body.scrollTop = 7 * 48;
  },
  details(e) {
    const end = e.day ? new Date(e.end - 1) : e.end, same = e.start.toDateString() === end.toDateString(), date = d => d.toLocaleDateString('de', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
    const when = e.day ? date(e.start) + (same ? '' : ' – ' + date(end)) : `${date(e.start)}, ${this.time(e.start)} – ${same ? '' : date(end) + ', '}${this.time(end)}`;
    const editable = e.cal.writable && !e.people;
    const row = (k, v) => v && h('div', { class: 'kv' }, h('span', {}, k), h('div', {}, v));
    const close = dialog(e.title, h('div', {}, row('Wann', when), row('Kalender', e.cal.name), row('Ort', e.location), row('Notizen', e.notes), e.series && row('Serie', 'Dieser Termin wiederholt sich.'),
      e.people && e.cal.writable ? h('p', { class: 'muted' }, 'Termine mit Teilnehmern änderst du auf iCloud.com, damit keine Absagen oder Änderungen ungewollt verschickt werden.') : null), [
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
