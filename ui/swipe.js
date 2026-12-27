'use strict';
// Wischen auf einer Zeile. Ablauf und Masse sind an Apples Mail-App (iOS 26) abgelesen: Die Knoepfe liegen fest hinter
// der Zeile und wachsen nacheinander heraus; beim Durchziehen eilt die Zeile voraus und der erste Knopf fuellt die Flaeche.
// Alles wird je Bild in einer Schleife berechnet, damit Finger, Zeile und Knoepfe nie auseinanderlaufen.
const spring = (x, w, eps) => ({ x, v: 0, to: x, w, eps });
// Kritisch gedaempfte Feder, exakt geloest: unabhaengig von der Bildrate und ohne Ueberschwingen.
function springStep(s, dt) {
  const d = s.x - s.to, c = s.v + s.w * d, e = Math.exp(-s.w * dt);
  s.x = s.to + (d + c * dt) * e; s.v = (s.v - s.w * c * dt) * e;
  if (Math.abs(s.x - s.to) > s.eps || Math.abs(s.v) > s.eps * 20) return true;
  s.x = s.to; s.v = 0; return false;
}
// Gefuellte Symbole: Flaeche weiss, Innenlinien in der Farbe des Knopfs.
const SOLID = {
  trash: ['M9 3h6a1 1 0 0 1 1 1v1.500h4a1 1 0 0 1 0 2H4a1 1 0 0 1 0-2h4V4a1 1 0 0 1 1-1zM5.500 8.500h13l-.9 11a2 2 0 0 1-2 1.800H8.400a2 2 0 0 1-2-1.800z', 'M9.700 11.500l.3 6.500M14.300 11.500l-.3 6.500'],
  more: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M6.75 12a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0zM10.75 12a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0zM14.75 12a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0z', 'pilldots'],
  unread: ['M4 5h16a1.500 1.500 0 0 1 1.500 1.500v11A1.500 1.500 0 0 1 20 19H4a1.500 1.500 0 0 1-1.500-1.500v-11A1.500 1.500 0 0 1 4 5z', 'M3 6.500l9 7 9-7'],
  read: ['M12 2.500l9 6a1.500 1.500 0 0 1 .5 1.200V19a1.500 1.500 0 0 1-1.500 1.500H4A1.500 1.500 0 0 1 2.500 19V9.700A1.500 1.500 0 0 1 3 8.500z', 'M3 10l9 6 9-6']
};
function solid(name) {
  if (!SOLID[name]) return icon(name);
  const [area, lines, extra] = SOLID[name], make = (tag, set) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in set) e.setAttribute(k, set[k]); return e; };
  const svg = make('svg', { viewBox: '0 0 24 24', class: 'icon solid', 'aria-hidden': 'true' });
  svg.append(make('path', { d: area }), make('path', { d: lines, class: 'cut ' + (extra || '') })); return svg;
}
class Swipe {
  // actions: vom Rand aus, die erste wird beim Durchziehen ausgeloest. {kind, icon, text, label, run}
  constructor(box, el, sign, actions, ended) {
    const single = actions.length === 1, W = this.W = single ? 62 : 56, G = this.G = 10;
    Object.assign(this, { box, el, sign, actions, ended, wide: box.clientWidth, open: G + actions.length * (W + G), dragging: false, full: false, busy: false, closing: false, outward: true, extreme: 0, trail: [] });
    this.goal = this.wide - 24;
    this.limit = Math.max(this.wide * .65, this.open + 40);
    this.finger = spring(0, 16, .3); this.lead = spring(0, 18, .002); this.slide = spring(0, 24, .004); this.dim = spring(1, 22, .004);
    this.bar = h('div', { class: 'swipe' }); this.bar.style.top = el.offsetTop + 'px'; this.bar.style.height = el.offsetHeight + 'px';
    this.items = actions.map((a, i) => {
      const pill = h('i', { class: a.kind }, solid(a.icon)), text = h('span', {}, a.text), b = h('button', { type: 'button', class: a.kind, 'aria-label': a.label, onclick: guard(() => { if (!this.busy) return a.run(); }) }, pill, text);
      b.style[sign < 0 ? 'right' : 'left'] = G + i * (W + G) + 'px'; b.style.width = W + 'px';
      return { b, pic: pill.firstChild, text, end: (i + 1) * (W + G), on: false, size: spring(0, 14, .004), fade: spring(0, 18, .004) };
    });
    this.bar.append(...this.items.map(i => i.b));
    box.append(this.bar); el.classList.add('swiped');
  }
  grab() { this.dragging = true; this.closing = false; this.finger.v = 0; this.trail = []; return this.finger.x; }
  move(x, t) {
    this.finger.x = this.finger.to = x; this.trail.push([t, x]); while (this.trail.length > 2 && t - this.trail[0][0] > 90) this.trail.shift();
    const far = x * this.sign, full = far >= (this.full ? this.limit - 14 : this.limit);
    if (full !== this.full) { this.full = full; if (navigator.vibrate) navigator.vibrate(8); }
    this.wake();
  }
  // Losgelassen: true, wenn die Hauptaktion ausgeloest werden soll.
  release(t) {
    this.dragging = false;
    if (this.full) return true;
    const a = this.trail[0], b = this.trail[this.trail.length - 1], v = a && b[0] > a[0] && t - b[0] < 60 ? (b[1] - a[1]) / (b[0] - a[0]) * 1000 : 0;
    const x = this.finger.x * this.sign, speed = v * this.sign;
    this.finger.v = v;
    if (speed > 250 ? x > 20 : speed < -250 ? false : x > this.open * .4) { this.finger.to = this.open * this.sign; this.wake(); } else this.close();
    return false;
  }
  close() {
    this.dragging = this.full = false; this.closing = true; this.finger.to = 0; this.wake();
    return new Promise(done => { this.done = done; setTimeout(done, 700); });
  }
  // Zeile ganz hinausschieben.
  leave() { this.full = this.busy = true; this.goal = this.wide; this.finger.to = this.finger.x; this.wake(); return new Promise(done => { this.done = done; setTimeout(done, 400); }); }
  destroy() {
    cancelAnimationFrame(this.frame); this.frame = 0; this.dead = true; this.bar.remove(); this.el.classList.remove('swiped');
    for (const k of ['transform', 'borderRadius', 'backgroundColor']) this.el.style[k] = '';
    if (this.done) this.done(); this.ended(this);
  }
  wake() { if (!this.frame && !this.dead) { this.last = 0; this.frame = requestAnimationFrame(t => this.step(t)); } }
  step(t) {
    this.frame = 0;
    if (!this.el.isConnected) return this.destroy();
    const dt = this.last ? Math.min(.034, (t - this.last) / 1000) : 1 / 60; this.last = t;
    let live = !this.dragging && springStep(this.finger, dt);
    this.lead.to = this.slide.to = this.full ? 1 : 0;
    live = springStep(this.lead, dt) || live; live = springStep(this.slide, dt) || live;
    const x = this.finger.x + (this.goal * this.sign - this.finger.x) * this.lead.x, far = Math.max(0, x * this.sign);
    // Erst nach ein paar Pixeln gilt die Richtung als gewechselt, sonst flackern die Knoepfe unter einem ruhenden Finger.
    if (this.outward ? far > this.extreme : far < this.extreme) this.extreme = far; else if (Math.abs(far - this.extreme) > 4) { this.outward = !this.outward; this.extreme = far; }
    for (const i of this.items) {
      if (this.outward && far >= i.end - 14) i.on = true; else if (!this.outward && far <= i.end + 6) i.on = false;
      i.size.to = i.fade.to = i.on ? 1 : 0; live = springStep(i.size, dt) || live; live = springStep(i.fade, dt) || live;
    }
    this.dim.to = this.full ? .3 : this.dragging && far > this.open + 3 ? .55 : 1; live = springStep(this.dim, dt) || live;
    this.draw(x, far);
    if (this.done && (this.closing ? far < 1.5 : far > this.wide - 4)) { const d = this.done; this.done = null; d(); }
    if (this.dead) return;
    if (live) this.frame = requestAnimationFrame(n => this.step(n)); else if (this.closing) this.destroy();
  }
  draw(x, far) {
    const s = this.el.style, more = Math.max(0, far - this.open) * (this.items.length > 1 ? 1 : this.lead.x);
    s.transform = `translate3d(${x.toFixed(2)}px,0,0)`; s.borderRadius = Math.min(26, far * .5).toFixed(1) + 'px';
    if (!this.el.classList.contains('on') || innerWidth <= 640) s.backgroundColor = `color-mix(in srgb,var(--on) ${Math.min(100, far / .6).toFixed(0)}%,var(--bg))`;
    this.items.forEach((i, n) => {
      const b = i.b.style;
      b.opacity = (i.fade.x * (n ? this.dim.x : 1)).toFixed(3); b.visibility = i.fade.x < .01 ? 'hidden' : '';
      b.transform = `translate3d(${n ? (this.sign * more).toFixed(2) : 0}px,0,0) scale(${Math.max(.05, i.size.x).toFixed(3)})`;
      if (n) return;
      b.width = this.W + more + 'px'; i.pic.style.transform = `translate3d(${(this.sign * more / 2 * this.slide.x).toFixed(2)}px,0,0)`; i.text.style.opacity = Math.max(0, 1 - this.slide.x * 1.4).toFixed(2);
    });
  }
}
// Zeile entfernen; die folgenden ruecken weich nach.
function collapseRow(el) {
  const height = el.offsetHeight, limit = el.parentElement.getBoundingClientRect().bottom + height, next = [];
  for (let e = el.nextElementSibling; e && e.getBoundingClientRect().top < limit; e = e.nextElementSibling) next.push(e);
  el.remove();
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches) for (const e of next) e.animate([{ transform: `translateY(${height}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.25,.8,.25,1)' });
}
