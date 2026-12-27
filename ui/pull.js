'use strict';
// Liste herunterziehen zum Aktualisieren. Abgelesen an Apples Mail-App und Apples Ladekreis: Die Liste gibt nur zaeh nach, darunter
// kommen acht Striche nacheinander im Uhrzeigersinn zum Vorschein. Ist der Kreis voll, zuckt er kurz auf und das Laden beginnt sofort,
// noch vor dem Loslassen. Danach ruht die Liste 60 Punkte tiefer, bis alles da ist.
class Pull {
  // run: laedt neu und liefert ein Promise. free: darf gerade gezogen werden?
  constructor(box, run, free = () => true) {
    Object.assign(this, { box, run, free, rest: 60, held: false, busy: false, touch: null });
    this.y = spring(0, 14, .3);
    this.wheel = h('div', { class: 'spokes', 'aria-hidden': 'true' }, ...Array.from({ length: 8 }, (_, i) => { const s = h('i'); s.style.setProperty('--i', i); return s; }));
    this.well = h('div', { class: 'well' }, this.wheel);
    box.addEventListener('touchstart', e => this.start(e), { passive: true });
    // Der Browser muss auf einen solchen Empfaenger warten, bevor er rollt. Deshalb haengt er nur dran, solange die Liste ganz oben steht.
    const move = e => this.move(e), arm = () => {
      const top = box.scrollTop <= 0; if (top !== this.armed && !this.held) { this.armed = top; box[top ? 'addEventListener' : 'removeEventListener']('touchmove', move, { passive: false }); }
      if (this.busy && !this.held && box.scrollTop > 10 && this.y.to) { this.y.to = 0; this.wake(); } // weitergelesen: Platz freigeben, geladen wird trotzdem
    };
    this.arm = arm; box.addEventListener('scroll', arm, { passive: true }); arm();
    box.addEventListener('touchend', () => this.end()); box.addEventListener('touchcancel', () => this.end());
  }
  // Zaehigkeit wie bei Apple: erst gut die Haelfte des Fingerwegs, dann immer weniger.
  give(x) { return x <= 0 ? 0 : 800 * (1 - 1 / (x * .55 / 800 + 1)); }
  back(y) { return (1 / (1 - y / 800) - 1) * 800 / .55; }
  get limit() { return Math.max(64, Math.min(110, this.box.clientHeight * .22)); }
  start(e) {
    if (e.touches.length > 1) return this.end();
    const { clientX: x, clientY: y } = e.touches[0];
    this.touch = this.box.scrollTop <= 0 ? { x, y } : null;
  }
  move(e) {
    const t = this.touch; if (!t || e.touches.length > 1) return;
    const dx = e.touches[0].clientX - t.x, dy = e.touches[0].clientY - t.y;
    if (!this.held) {
      const down = dy > 0 && dy >= Math.abs(dx);
      if (Math.hypot(dx, dy) < 7) { if (down && e.cancelable) e.preventDefault(); return; }
      if (!down || !e.cancelable || this.box.scrollTop > 0 || !this.free()) { this.touch = null; return; }
      this.held = true; this.fired = this.busy; t.from = this.back(this.y.x) - 7;
      if (!this.well.isConnected) this.box.before(this.well);
    }
    if (e.cancelable) e.preventDefault();
    const x = t.from + dy;
    this.y.x = this.y.to = this.give(x); this.y.v = 0;
    this.box.scrollTop = x < 0 ? -x : 0; // zurueckgeschoben: rollt die Liste einfach weiter
    if (!this.fired && this.y.x >= this.limit) this.fire();
    this.wake();
  }
  end() {
    this.touch = null; if (!this.held) return;
    this.held = false; this.arm(); this.y.to = this.busy && this.box.scrollTop <= 10 ? this.rest : 0; this.wake();
  }
  async fire() {
    this.fired = this.busy = true; if (navigator.vibrate) navigator.vibrate(8);
    this.wheel.classList.add('go');
    const least = new Promise(r => setTimeout(r, 900)); // sonst blitzt der Kreis nur auf
    try { await this.run(); } catch (e) { fail(e); }
    await least; this.busy = false; this.wheel.classList.add('out');
    if (!this.held) { this.y.to = 0; this.wake(); }
  }
  wake() { if (!this.frame) { this.last = 0; this.frame = requestAnimationFrame(t => this.step(t)); } }
  step(t) {
    this.frame = 0;
    const dt = this.last ? Math.min(.034, (t - this.last) / 1000) : 1 / 60, live = !this.held && springStep(this.y, dt), y = this.y.x, s = this.box.style; this.last = t;
    if (!this.held && !live && !y) { s.transform = s.clipPath = ''; this.well.remove(); if (!this.busy) this.wheel.classList.remove('go', 'out'); return; }
    s.transform = `translate3d(0,${y.toFixed(2)}px,0)`; s.clipPath = `inset(0 0 ${y.toFixed(2)}px 0)`;
    this.well.style.top = this.box.offsetTop + 'px'; this.well.style.height = y.toFixed(2) + 'px';
    const from = this.limit * .4, part = (y - from) / (this.limit - from) * 8;
    if (!this.wheel.classList.contains('go')) [...this.wheel.children].forEach((e, i) => { e.style.opacity = Math.max(0, Math.min(1, part - i)).toFixed(2); });
    if (live) this.frame = requestAnimationFrame(n => this.step(n));
  }
}
