// Entrada: Apple Pencil (presión e inclinación), dedo y ratón.
// Gestos como en Procreate: dos dedos mueven, giran y acercan; tocar con dos dedos deshace, con tres rehace.
import type { Dab, PaintEngine } from './gl/engine';

export interface InputHooks {
  /** radio actual del pincel en píxeles del lienzo y separación entre toques */
  brush(): { radius: number; spacing: number };
  begin(): void;
  end(): void;
  pick(x: number, y: number): void;
  undo(): void;
  redo(): void;
  /** el gotero está activo */
  picking(): boolean;
  viewChanged(): void;
}

interface Touch { id: number; x: number; y: number; x0: number; y0: number }

export class CanvasInput {
  private penSeen = false;
  private drawing: number | null = null;
  private last: { x: number; y: number; p: number; t: number; tilt: number; az: number | null } | null = null;
  private smooth: { x: number; y: number } | null = null;
  private carry = 0;
  private angle = 0;
  private touches = new Map<number, Touch>();
  private gesture: { d0: number; a0: number; cx0: number; cy0: number; view0: PaintEngine['view']; t0: number; max: number; moved: boolean } | null = null;
  private pan: { x: number; y: number; view0: PaintEngine['view'] } | null = null;
  private hold: number | null = null;
  private spaceDown = false;
  private off: (() => void)[] = [];

  constructor(private el: HTMLCanvasElement, private engine: PaintEngine, private hooks: InputHooks) {
    const on = <K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      el.addEventListener(t, f as EventListener, o);
      this.off.push(() => el.removeEventListener(t, f as EventListener));
    };
    on('pointerdown', (e) => this.down(e));
    on('pointermove', (e) => this.move(e));
    on('pointerup', (e) => this.up(e));
    on('pointercancel', (e) => this.up(e));
    on('wheel', (e) => this.wheel(e), { passive: false });
    on('contextmenu', (e) => e.preventDefault());
    const kd = (e: KeyboardEvent) => { if (e.code === 'Space') this.spaceDown = true; };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') this.spaceDown = false; };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    this.off.push(() => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); });
  }

  destroy() { this.off.forEach((f) => f()); }

  private screen(e: PointerEvent | WheelEvent) {
    const r = this.el.getBoundingClientRect();
    const k = this.el.width / r.width;
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
  }

  private down(e: PointerEvent) {
    this.el.setPointerCapture(e.pointerId);
    if (e.pointerType === 'pen') this.penSeen = true;
    const s = this.screen(e);
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { id: e.pointerId, x: s.x, y: s.y, x0: s.x, y0: s.y });
      if (this.touches.size >= 2) {
        // un segundo dedo cancela el trazo de dedo que empezaba
        if (this.drawing !== null) { this.hooks.end(); this.drawing = null; }
        this.clearHold();
        this.startGesture();
        return;
      }
      if (this.penSeen) return; // con lápiz, el dedo no pinta (rechazo de palma)
      this.hold = window.setTimeout(() => { this.hold = null; if (this.drawing === e.pointerId) { this.hooks.end(); this.drawing = null; } const c = this.engine.toCanvas(s.x, s.y); this.hooks.pick(c[0], c[1]); }, 450);
    }
    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2 || this.spaceDown)) {
      this.pan = { x: s.x, y: s.y, view0: { ...this.engine.view } };
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const [cx, cy] = this.engine.toCanvas(s.x, s.y);
    if (this.hooks.picking() || e.altKey) { this.hooks.pick(cx, cy); return; }
    this.drawing = e.pointerId;
    this.smooth = { x: cx, y: cy };
    this.carry = 0;
    const { p, tilt, az } = this.read(e);
    this.last = { x: cx, y: cy, p, t: e.timeStamp, tilt, az };
    this.hooks.begin();
    this.emit({ x: cx, y: cy, pressure: p, angle: this.angle, tilt, azimuth: az });
  }

  private read(e: PointerEvent) {
    let p = e.pointerType === 'pen' ? e.pressure : e.pointerType === 'touch' ? 0.75 : 0.7;
    if (e.pointerType === 'pen' && p === 0) p = 0.05;
    const ev = e as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number };
    let tilt = 0;
    let az: number | null = null;
    if (e.pointerType === 'pen') {
      if (typeof ev.altitudeAngle === 'number') {
        tilt = 1 - ev.altitudeAngle / (Math.PI / 2);
        az = typeof ev.azimuthAngle === 'number' ? ev.azimuthAngle : null;
      } else if (e.tiltX || e.tiltY) {
        const tx = (e.tiltX * Math.PI) / 180, ty = (e.tiltY * Math.PI) / 180;
        const alt = Math.atan(1 / Math.hypot(Math.tan(tx), Math.tan(ty)));
        tilt = 1 - alt / (Math.PI / 2);
        az = Math.atan2(Math.tan(ty), Math.tan(tx));
      }
    }
    // el giro de la vista también gira la dirección de inclinación
    if (az !== null) az -= this.engine.view.rot;
    return { p: Math.min(1, Math.max(0, p)), tilt: Math.min(1, Math.max(0, tilt)), az };
  }

  private move(e: PointerEvent) {
    const s = this.screen(e);
    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
      const t = this.touches.get(e.pointerId)!;
      t.x = s.x; t.y = s.y;
      if (Math.hypot(t.x - t.x0, t.y - t.y0) > 12) this.clearHold();
      if (this.gesture) { this.updateGesture(); return; }
    }
    if (this.pan) {
      this.engine.view = { ...this.pan.view0, x: this.pan.view0.x + s.x - this.pan.x, y: this.pan.view0.y + s.y - this.pan.y };
      this.engine.dirty = true;
      this.hooks.viewChanged();
      return;
    }
    if (this.drawing !== e.pointerId || !this.last) return;
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    for (const ce of events.length ? events : [e]) {
      const cs = this.screen(ce);
      const [cx, cy] = this.engine.toCanvas(cs.x, cs.y);
      const { p, tilt, az } = this.read(ce);
      this.segment(cx, cy, p, tilt, az, ce.timeStamp);
    }
  }

  /** Reparte toques a lo largo del tramo, con suavizado ligero y presión interpolada. */
  private segment(x: number, y: number, p: number, tilt: number, az: number | null, t: number) {
    const last = this.last!;
    const sm = this.smooth!;
    sm.x += (x - sm.x) * 0.6;
    sm.y += (y - sm.y) * 0.6;
    const dx = sm.x - last.x, dy = sm.y - last.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.01) return;
    const target = Math.atan2(dy, dx);
    let da = target - this.angle;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    this.angle += da * Math.min(1, dist / 6);
    const { radius, spacing } = this.hooks.brush();
    const step = Math.max(0.6, radius * spacing);
    let d = step - this.carry;
    while (d <= dist) {
      const k = d / dist;
      this.emit({ x: last.x + dx * k, y: last.y + dy * k, pressure: last.p + (p - last.p) * k, angle: this.angle, tilt: last.tilt + (tilt - last.tilt) * k, azimuth: az ?? last.az });
      d += step;
    }
    this.carry = dist - (d - step);
    this.last = { x: sm.x, y: sm.y, p, t, tilt, az };
  }

  private emit(d: Dab) { this.engine.dab(d); }

  private up(e: PointerEvent) {
    this.clearHold();
    if (e.pointerType === 'touch') {
      this.touches.delete(e.pointerId);
      if (this.gesture && this.touches.size === 0) {
        const g = this.gesture;
        this.gesture = null;
        if (!g.moved && e.timeStamp - g.t0 < 350) { if (g.max === 2) this.hooks.undo(); else if (g.max >= 3) this.hooks.redo(); }
      }
    }
    if (this.pan) { this.pan = null; return; }
    if (this.drawing === e.pointerId) {
      this.drawing = null;
      this.last = null;
      this.hooks.end();
    }
  }

  private clearHold() { if (this.hold !== null) { clearTimeout(this.hold); this.hold = null; } }

  private pair() {
    const [a, b] = [...this.touches.values()];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(b.x - a.x, b.y - a.y), a: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  private startGesture() {
    const p = this.pair();
    this.gesture = { d0: p.d, a0: p.a, cx0: p.cx, cy0: p.cy, view0: { ...this.engine.view }, t0: performance.now(), max: this.touches.size, moved: false };
  }

  private updateGesture() {
    const g = this.gesture!;
    g.max = Math.max(g.max, this.touches.size);
    if (this.touches.size < 2) return;
    const p = this.pair();
    if (Math.abs(p.d - g.d0) > 14 || Math.hypot(p.cx - g.cx0, p.cy - g.cy0) > 14) g.moved = true;
    if (!g.moved) return;
    const k = p.d / (g.d0 || 1);
    const rot = p.a - g.a0;
    // el punto del lienzo bajo el centro inicial de los dedos sigue bajo los dedos
    const v0 = g.view0;
    const scale = Math.min(40, Math.max(0.05, v0.scale * k));
    const r = v0.rot + rot;
    const ox = g.cx0 - v0.x, oy = g.cy0 - v0.y;
    const kk = scale / v0.scale;
    const c = Math.cos(rot), s = Math.sin(rot);
    const nx = (ox * c - oy * s) * kk, ny = (ox * s + oy * c) * kk;
    this.engine.view = { scale, rot: r, x: p.cx - nx, y: p.cy - ny };
    this.engine.dirty = true;
    this.hooks.viewChanged();
  }

  private wheel(e: WheelEvent) {
    e.preventDefault();
    const s = this.screen(e);
    const v = this.engine.view;
    const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    const scale = Math.min(40, Math.max(0.05, v.scale * k));
    const kk = scale / v.scale;
    this.engine.view = { ...v, scale, x: s.x - (s.x - v.x) * kk, y: s.y - (s.y - v.y) * kk };
    this.engine.dirty = true;
    this.hooks.viewChanged();
  }
}
