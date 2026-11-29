// Motor de pintura del Taller (WebGL2). Sin dependencias de React ni de los modelos de Masu.
import {
  COPY_FS, DAB_FS, DRY_FS, FILL_FS, FLOW_FS, FULL_VS, PICKUP_FS, QUAD_VS, RENDER_FS, SET_FS, SETTLE_FS, WATER_DAB_FS,
} from './shaders';
import type { Medium } from '../media';
import type { Paper } from '../papers';

export type Rgb = [number, number, number];
export interface Rect { x: number; y: number; w: number; h: number }

export interface Dab {
  x: number;
  y: number;
  /** presión ya con su curva, 0..1 */
  pressure: number;
  /** dirección del trazo en radianes */
  angle: number;
  /** 0 = lápiz vertical, 1 = acostado */
  tilt: number;
  /** dirección hacia donde se inclina el lápiz (radianes) o null */
  azimuth: number | null;
}

export interface StrokeSettings {
  medium: Medium;
  size: number;         // radio en píxeles del lienzo
  color: Rgb;           // sRGB 0..255
  load: number;         // carga 0..1
  water: number;        // 0..1 agua extra (gouache, acuarela)
  clean: boolean;       // limpiar el pincel en cada trazo
}

interface Tex { tex: WebGLTexture; w: number; h: number; fmt: 'f16' | 'rg16' | 'u8' }
interface UndoEntry { rect: Rect; paint: Tex; surf: Tex }

const BRUSH = 64;
const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const toLin = (c: Rgb): Rgb => [lin(c[0]), lin(c[1]), lin(c[2])];

export class PaintEngine {
  readonly gl: WebGL2RenderingContext;
  readonly w: number;
  readonly h: number;
  private progs = new Map<string, { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }>();
  private fbos = new Map<string, WebGLFramebuffer>();
  private vao: WebGLVertexArrayObject;
  paintA!: Tex; paintB!: Tex; surfA!: Tex; surfB!: Tex;
  waterA!: Tex; waterB!: Tex; wpigA!: Tex; wpigB!: Tex;
  prevPaint!: Tex; prevSurf!: Tex;
  brushA!: Tex; brushB!: Tex;
  paper!: Tex;
  ref: Tex | null = null;
  paperScale = 1024;
  paperColor: Rgb = [246, 243, 236];
  private undo: UndoEntry[] = [];
  private redo: UndoEntry[] = [];
  private undoBytes = 0;
  private strokeBox: Rect | null = null;
  private waterBox: Rect | null = null;
  private wetBox: Rect | null = null;
  private waterFrames = 0;
  private wetUntil = 0;
  private stroke: StrokeSettings | null = null;
  private seed = 0;
  /** inclinación del lienzo para que el agua escurra: vector en píxeles por paso */
  gravity: [number, number] = [0, 0];
  view = { x: 0, y: 0, scale: 1, rot: 0 };
  light = { azimuth: -2.3, elevation: 0.75 };
  relief = 1;
  showWet = false;
  refAlpha = 0;
  dirty = true;
  /** se llama cuando cambia lo que se puede deshacer */
  onHistory: (() => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement, w: number, h: number) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false, desynchronized: true } as WebGLContextAttributes);
    if (!gl) throw new Error('webgl2');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('float');
    this.gl = gl;
    this.w = w;
    this.h = h;
    this.vao = gl.createVertexArray()!;
    const f16 = () => this.tex(w, h, 'f16');
    this.paintA = f16(); this.paintB = f16(); this.surfA = f16(); this.surfB = f16();
    this.waterA = this.tex(w, h, 'rg16'); this.waterB = this.tex(w, h, 'rg16');
    this.wpigA = f16(); this.wpigB = f16();
    this.prevPaint = f16(); this.prevSurf = f16();
    this.brushA = this.tex(BRUSH, BRUSH, 'f16'); this.brushB = this.tex(BRUSH, BRUSH, 'f16');
    this.paper = this.tex(4, 4, 'u8', true);
    this.fitView();
  }

  // ---------- recursos ----------
  private tex(w: number, h: number, fmt: Tex['fmt'], repeat = false, data: ArrayBufferView | null = null): Tex {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (fmt === 'u8') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    else if (fmt === 'rg16') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, w, h, 0, gl.RG, gl.HALF_FLOAT, data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return { tex, w, h, fmt };
  }

  private free(t: Tex) {
    const id = (t.tex as unknown as { __id?: number }).__id;
    if (id !== undefined) {
      for (const [k, f] of this.fbos) if (k.split(',').includes(String(id))) { this.gl.deleteFramebuffer(f); this.fbos.delete(k); }
    }
    this.gl.deleteTexture(t.tex);
  }

  private prog(name: string, vs: string, fs: string) {
    let e = this.progs.get(name);
    if (e) return e;
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(p)}`);
    e = { p, u: new Map() };
    this.progs.set(name, e);
    return e;
  }

  /** Compila todo de una vez (para que el primer trazo no se trabe). */
  warmUp() {
    this.prog('dab', QUAD_VS, DAB_FS); this.prog('pickup', FULL_VS, PICKUP_FS); this.prog('fill', FULL_VS, FILL_FS);
    this.prog('wdab', QUAD_VS, WATER_DAB_FS); this.prog('flow', QUAD_VS, FLOW_FS); this.prog('settle', QUAD_VS, SETTLE_FS);
    this.prog('dry', QUAD_VS, DRY_FS); this.prog('copy', QUAD_VS, COPY_FS); this.prog('set', QUAD_VS, SET_FS);
    this.prog('render', FULL_VS, RENDER_FS);
  }

  private fbo(targets: Tex[]) {
    const key = targets.map((t) => (t.tex as unknown as { __id?: number }).__id ?? this.texId(t)).join(',');
    let f = this.fbos.get(key);
    if (f) return f;
    const gl = this.gl;
    f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    targets.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t.tex, 0));
    gl.drawBuffers(targets.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    this.fbos.set(key, f);
    return f;
  }
  private nextId = 1;
  private texId(t: Tex) { const o = t.tex as unknown as { __id?: number }; o.__id = this.nextId++; return o.__id; }

  private run(name: string, vs: string, fs: string, targets: Tex[] | null, uniforms: Record<string, number | number[] | Tex>, rect?: Rect) {
    const gl = this.gl;
    const { p, u } = this.prog(name, vs, fs);
    gl.useProgram(p);
    let unit = 0;
    const loc = (n: string) => { if (!u.has(n)) u.set(n, gl.getUniformLocation(p, n)); return u.get(n)!; };
    for (const [n, v] of Object.entries(uniforms)) {
      const l = loc(n);
      if (l === null) continue;
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (Array.isArray(v)) {
        if (v.length === 2) gl.uniform2fv(l, v); else if (v.length === 3) gl.uniform3fv(l, v); else if (v.length === 4) gl.uniform4fv(l, v); else gl.uniformMatrix3fv(l, false, v);
      } else {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, v.tex);
        gl.uniform1i(l, unit++);
      }
    }
    if (targets) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo(targets));
      gl.viewport(0, 0, targets[0].w, targets[0].h);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
    const r = rect ?? (targets ? { x: 0, y: 0, w: targets[0].w, h: targets[0].h } : null);
    if (r) { const l1 = loc('uRect'); if (l1) gl.uniform4f(l1, r.x, r.y, r.w, r.h); const l2 = 'uSize' in uniforms ? null : loc('uSize'); if (l2 && targets) gl.uniform2f(l2, targets[0].w, targets[0].h); }
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Copia una región entre texturas del mismo formato. */
  private blit(src: Tex, dst: Tex, r: Rect, dx = r.x, dy = r.y) {
    const gl = this.gl;
    if (this.fbo([src]) === this.fbo([dst])) { if (import.meta.env.DEV) console.warn('BLIT-MISMO ' + (src === dst) + ' ' + String(new Error().stack).replace(/\s+/g, ' ').slice(0, 400)); return; }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo([src]));
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbo([dst]));
    gl.blitFramebuffer(r.x, r.y, r.x + r.w, r.y + r.h, dx, dy, dx + r.w, dy + r.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  private clip(r: Rect): Rect | null {
    const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y));
    const x2 = Math.min(this.w, Math.ceil(r.x + r.w)), y2 = Math.min(this.h, Math.ceil(r.y + r.h));
    return x2 > x && y2 > y ? { x, y, w: x2 - x, h: y2 - y } : null;
  }
  private union(a: Rect | null, b: Rect): Rect {
    if (!a) return { ...b };
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  }

  // ---------- papel y referencia ----------
  setPaper(p: Paper) {
    this.free(this.paper);
    this.paper = this.tex(p.size, p.size, 'u8', true, p.data);
    // con mipmaps el grano se promedia al alejarse: sin moiré ni "cuerda" en el trazo
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.paper.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.paperScale = p.size * p.scale;
    this.paperColor = p.color;
    this.dirty = true;
  }

  setReference(img: TexImageSource | null) {
    if (this.ref) { this.free(this.ref); this.ref = null; }
    if (!img) { this.dirty = true; return; }
    const c = document.createElement('canvas');
    c.width = this.w; c.height = this.h;
    const x = c.getContext('2d')!;
    const iw = (img as HTMLImageElement).width, ih = (img as HTMLImageElement).height;
    const s = Math.max(this.w / iw, this.h / ih);
    x.drawImage(img as CanvasImageSource, (this.w - iw * s) / 2, (this.h - ih * s) / 2, iw * s, ih * s);
    const gl = this.gl;
    this.ref = this.tex(this.w, this.h, 'u8');
    gl.bindTexture(gl.TEXTURE_2D, this.ref.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    this.dirty = true;
  }

  // ---------- trazos ----------
  beginStroke(s: StrokeSettings) {
    this.stroke = s;
    this.seed = Math.random();
    this.strokeBox = null;
    const m = s.medium;
    const color = toLin(s.color);
    this.run('fill', FULL_VS, FILL_FS, [this.brushB], { uBrush: this.brushA, uColor: color, uLoad: m.charge > 0 ? s.load * m.charge : 0, uClean: s.clean || m.charge === 0 ? 1 : 0, uKeepDirt: 0.35 });
    if (m.charge === 0) this.run('set', QUAD_VS, SET_FS, [this.brushB], { uSrc: this.brushA, uMul: [0, 0, 0, 0], uAdd: [0, 0, 0, 0] });
    [this.brushA, this.brushB] = [this.brushB, this.brushA];
  }

  dab(d: Dab) {
    const s = this.stroke;
    if (!s) return;
    const m = s.medium;
    const tiltGrow = 1 + d.tilt * m.tiltSpread;
    const radius = Math.max(0.6, s.size * (m.minSize + (1 - m.minSize) * d.pressure ** m.sizeCurve) * tiltGrow);
    const aspect = m.aspect * (1 + d.tilt * m.tiltSpread * 0.8);
    const ang = m.followAzimuth && d.azimuth !== null && d.tilt > 0.25 ? d.azimuth : d.angle;
    const axis = [Math.cos(ang), Math.sin(ang)];
    const reach = radius * Math.max(aspect, 1) + 2;
    const rect = this.clip({ x: d.x - reach, y: d.y - reach, w: reach * 2, h: reach * 2 });
    if (!rect) return;
    const press = m.flowCurve === 0 ? 1 : d.pressure ** m.flowCurve;
    const common = {
      uCenter: [d.x, d.y], uRadius: radius, uAspect: aspect, uAxis: axis, uPress: press, uHard: m.hardness,
      uBristles: m.bristles, uBristleAmt: m.bristleAmt, uSeed: this.seed, uSquare: m.square,
    };
    const water = m.water + s.water * m.waterFromSlider;
    if (m.paints) {
      this.run('dab', QUAD_VS, DAB_FS, [this.paintB, this.surfB], {
        ...common, uPaint: this.paintA, uSurf: this.surfA, uBrush: this.brushA, uPaper: this.paper, uPaperScale: this.paperScale,
        uFlow: m.flow * (1 - s.water * m.waterThins), uCover: m.cover * (1 - s.water * m.waterThins * 0.7), uImpasto: m.impasto * (1 - s.water * 0.8),
        uWet: m.wet, uDryRate: m.dryRate, uOil: m.oil, uKnife: m.knife, uDryBrush: m.dryBrush, uErase: m.erase ? 1 : 0,
      }, rect);
    }
    if (water > 0.001 || m.lift > 0) {
      this.run('wdab', QUAD_VS, WATER_DAB_FS, [this.waterB, this.wpigB], {
        ...common, uWater: this.waterA, uWPig: this.wpigA, uBrush: this.brushA, uWaterAmt: water * m.spacing * 1.8, uPigment: m.pigment * (m.paints ? 0.6 : 1) * m.spacing * 4, uLift: m.lift,
      }, rect);
      this.blit(this.waterB, this.waterA, rect);
      this.blit(this.wpigB, this.wpigA, rect);
      this.waterBox = this.union(this.waterBox, rect);
      this.waterFrames = Math.max(this.waterFrames, 900);
    }
    if (m.charge >= 0) {
      this.run('pickup', FULL_VS, PICKUP_FS, [this.brushB], {
        ...common, uPaint: this.paintA, uSurf: this.surfA, uBrush: this.brushA, uSize: [this.w, this.h],
        uPickup: m.pickup, uRewet: m.rewet, uDeplete: m.deplete,
      });
      [this.brushA, this.brushB] = [this.brushB, this.brushA];
    }
    if (m.paints) {
      this.blit(this.paintB, this.paintA, rect);
      this.blit(this.surfB, this.surfA, rect);
      if (m.dryRate > 0) { this.wetBox = this.union(this.wetBox, rect); this.wetUntil = Math.max(this.wetUntil, performance.now() + 1500 / m.dryRate); }
    }
    if (m.erase) {
      this.run('set', QUAD_VS, SET_FS, [this.waterB], { uSrc: this.waterA, uMul: [0, 0, 0, 0], uAdd: [0, 0, 0, 0] }, rect);
      this.blit(this.waterB, this.waterA, rect);
    }
    this.strokeBox = this.union(this.strokeBox, rect);
    this.dirty = true;
  }

  endStroke() {
    this.stroke = null;
    const box = this.strokeBox && this.clip(this.strokeBox);
    this.strokeBox = null;
    if (!box) return;
    const e: UndoEntry = { rect: box, paint: this.tex(box.w, box.h, 'f16'), surf: this.tex(box.w, box.h, 'f16') };
    this.blit(this.prevPaint, e.paint, box, 0, 0);
    this.blit(this.prevSurf, e.surf, box, 0, 0);
    this.blit(this.paintA, this.prevPaint, box);
    this.blit(this.surfA, this.prevSurf, box);
    this.pushUndo(e);
    for (const r of this.redo) this.freeEntry(r);
    this.redo = [];
    this.onHistory?.();
  }

  private entryBytes(e: UndoEntry) { return e.rect.w * e.rect.h * 16; }
  private freeEntry(e: UndoEntry) { this.free(e.paint); this.free(e.surf); }
  private pushUndo(e: UndoEntry) {
    this.undo.push(e);
    this.undoBytes += this.entryBytes(e);
    while ((this.undoBytes > 160e6 || this.undo.length > 60) && this.undo.length > 1) {
      const old = this.undo.shift()!;
      this.undoBytes -= this.entryBytes(old);
      this.freeEntry(old);
    }
  }

  private swapRegion(e: UndoEntry): UndoEntry {
    const r = e.rect;
    const back: UndoEntry = { rect: r, paint: this.tex(r.w, r.h, 'f16'), surf: this.tex(r.w, r.h, 'f16') };
    this.blit(this.paintA, back.paint, r, 0, 0);
    this.blit(this.surfA, back.surf, r, 0, 0);
    const src = { x: 0, y: 0, w: r.w, h: r.h };
    for (const [from, to] of [[e.paint, this.paintA], [e.paint, this.prevPaint], [e.surf, this.surfA], [e.surf, this.prevSurf]] as const) this.blit(from, to, src, r.x, r.y);
    for (const t of [this.waterA, this.wpigA]) this.run('set', QUAD_VS, SET_FS, [t === this.waterA ? this.waterB : this.wpigB], { uSrc: t, uMul: [0, 0, 0, 0], uAdd: [0, 0, 0, 0] }, r);
    this.blit(this.waterB, this.waterA, r);
    this.blit(this.wpigB, this.wpigA, r);
    this.freeEntry(e);
    this.dirty = true;
    return back;
  }

  canUndo() { return this.undo.length > 0; }
  canRedo() { return this.redo.length > 0; }
  undoStep() { const e = this.undo.pop(); if (!e) return; this.undoBytes -= this.entryBytes(e); this.redo.push(this.swapRegion(e)); this.onHistory?.(); }
  redoStep() { const e = this.redo.pop(); if (!e) return; this.pushUndo(this.swapRegion(e)); this.onHistory?.(); }

  // ---------- agua y secado ----------
  /** Un paso de simulación; devuelve si sigue habiendo agua corriendo. */
  step(dt: number, opts: { evap: number; settle: number; granulation: number; edgeDark: number; flow: number }) {
    let busy = false;
    if (this.waterBox && this.waterFrames > 0) {
      const iters = 2;
      for (let i = 0; i < iters; i++) {
        const wb: Rect = this.waterBox!;
        const box: Rect = this.clip({ x: wb.x - 2, y: wb.y - 2, w: wb.w + 4, h: wb.h + 4 })!;
        this.waterBox = box;
        this.run('flow', QUAD_VS, FLOW_FS, [this.waterB, this.wpigB], {
          uWater: this.waterA, uWPig: this.wpigA, uPaper: this.paper, uPaperScale: this.paperScale, uGravity: this.gravity, uRate: opts.flow, uRelief: 0.35, uDiffuse: 0.06, uRetain: 0.3,
        }, box);
        const final = this.waterFrames <= 1 ? 1 : 0;
        this.run('settle', QUAD_VS, SETTLE_FS, [this.waterA, this.wpigA, this.paintB, this.surfB], {
          uWater: this.waterB, uWPig: this.wpigB, uPaint: this.paintA, uSurf: this.surfA, uPaper: this.paper, uPaperScale: this.paperScale,
          uEvap: final ? 10 : opts.evap, uSettle: opts.settle, uGranulation: opts.granulation, uEdgeDark: opts.edgeDark, uPaperDry: 0.004,
        }, box);
        this.blit(this.paintB, this.paintA, box);
        this.blit(this.surfB, this.surfA, box);
        this.waterFrames--;
        if (this.waterFrames <= 0) {
          this.blit(this.paintA, this.prevPaint, box);
          this.blit(this.surfA, this.prevSurf, box);
          this.waterBox = null;
          break;
        }
      }
      busy = true;
      this.dirty = true;
    }
    if (this.wetBox && performance.now() > this.wetUntil) this.wetBox = null;
    if (this.wetBox) {
      const box = this.clip(this.wetBox)!;
      this.run('dry', QUAD_VS, DRY_FS, [this.surfB], { uSurf: this.surfA, uDt: dt, uSpeed: 1 }, box);
      this.blit(this.surfB, this.surfA, box);
      this.blit(this.surfA, this.prevSurf, box);
      this.dirty = true;
    }
    return busy;
  }

  /** Lo que haría un secador: todo seco, el pigmento del agua se queda en el papel. */
  dryAll() {
    if (this.waterBox) { this.waterFrames = 1; this.step(0, { evap: 10, settle: 1, granulation: 0, edgeDark: 0, flow: 0 }); }
    const all = { x: 0, y: 0, w: this.w, h: this.h };
    this.run('set', QUAD_VS, SET_FS, [this.surfB], { uSrc: this.surfA, uMul: [1, 0, 1, 1], uAdd: [0, 0, 0, 0] }, all);
    this.blit(this.surfB, this.surfA, all);
    this.blit(this.surfA, this.prevSurf, all);
    this.wetBox = null;
    this.dirty = true;
  }

  /** Moja todo el papel (para acuarela húmedo sobre húmedo). */
  wetAll(amount = 0.25) {
    const all = { x: 0, y: 0, w: this.w, h: this.h };
    this.run('set', QUAD_VS, SET_FS, [this.waterB], { uSrc: this.waterA, uMul: [1, 1, 1, 1], uAdd: [amount, 1, 0, 0] }, all);
    this.blit(this.waterB, this.waterA, all);
    this.waterBox = all;
    this.waterFrames = Math.max(this.waterFrames, 1200);
    this.dirty = true;
  }

  clearAll() {
    const all = { x: 0, y: 0, w: this.w, h: this.h };
    for (const [src, dst] of [[this.paintA, this.paintB], [this.surfA, this.surfB], [this.waterA, this.waterB], [this.wpigA, this.wpigB]] as const) {
      this.run('set', QUAD_VS, SET_FS, [dst], { uSrc: src, uMul: [0, 0, 0, 0], uAdd: [0, 0, 0, 0] }, all);
      this.blit(dst, src, all);
    }
    this.blit(this.paintA, this.prevPaint, all);
    this.blit(this.surfA, this.prevSurf, all);
    this.waterBox = null; this.wetBox = null;
    for (const e of [...this.undo, ...this.redo]) this.freeEntry(e);
    this.undo = []; this.redo = []; this.undoBytes = 0;
    this.onHistory?.();
    this.dirty = true;
  }

  // ---------- vista ----------
  fitView() {
    const cw = this.canvas.width || 1, ch = this.canvas.height || 1;
    const scale = Math.min(cw / this.w, ch / this.h) * 0.92;
    this.view = { scale, rot: 0, x: (cw - this.w * scale) / 2, y: (ch - this.h * scale) / 2 };
    this.dirty = true;
  }
  /** pantalla (píxeles del canvas HTML) -> lienzo */
  toCanvas(sx: number, sy: number): [number, number] {
    const { x, y, scale, rot } = this.view;
    const dx = (sx - x) / scale, dy = (sy - y) / scale;
    const c = Math.cos(-rot), s = Math.sin(-rot);
    return [dx * c - dy * s, dx * s + dy * c];
  }
  private viewMatrix(): number[] {
    // columna mayor: c = R(-rot) * (p - t) / scale
    const { x, y, scale, rot } = this.view;
    const c = Math.cos(-rot) / scale, s = Math.sin(-rot) / scale;
    const tx = -(c * x - s * y), ty = -(s * x + c * y);
    return [c, s, 0, -s, c, 0, tx, ty, 1];
  }

  private renderUniforms(screenW: number, screenH: number, view: number[]) {
    const bg = toLin([32, 31, 30]);
    const L = [Math.cos(this.light.azimuth) * Math.cos(this.light.elevation), Math.sin(this.light.azimuth) * Math.cos(this.light.elevation), Math.sin(this.light.elevation)];
    return {
      uPaint: this.paintA, uSurf: this.surfA, uWater: this.waterA, uWPig: this.wpigA, uPaper: this.paper, uRef: this.ref ?? this.paper,
      uSize: [this.w, this.h], uScreen: [screenW, screenH], uView: view, uPaperScale: this.paperScale, uPaperColor: toLin(this.paperColor), uBg: bg,
      uLight: L, uRelief: 2.6 * this.relief, uPaperRelief: 0.7 * this.relief, uShowWet: this.showWet ? 1 : 0, uRefAlpha: this.ref ? this.refAlpha : 0,
    };
  }

  render() {
    this.run('render', FULL_VS, RENDER_FS, null, this.renderUniforms(this.canvas.width, this.canvas.height, this.viewMatrix()));
    this.dirty = false;
  }

  /** Para pruebas: valores crudos de una textura en un punto. */
  peek(name: 'paintA' | 'surfA' | 'waterA' | 'wpigA', x: number, y: number): number[] {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo([this[name]]));
    const px = new Float32Array(4);
    gl.readPixels(Math.floor(x), Math.floor(y), 1, 1, gl.RGBA, gl.FLOAT, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return Array.from(px, (v) => Math.round(v * 1000) / 1000);
  }

  /** Color que se ve en un punto del lienzo (gotero). */
  pick(cx: number, cy: number): Rgb {
    const gl = this.gl;
    const t = this.tex(1, 1, 'u8');
    this.run('render', FULL_VS, RENDER_FS, [t], this.renderUniforms(1, 1, [1, 0, 0, 0, 1, 0, cx - 0.5, cy - 0.5, 1]));
    const px = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.free(t);
    return [px[0], px[1], px[2]];
  }

  /** El cuadro terminado, a tamaño real, como imagen. */
  async exportBlob(): Promise<Blob> {
    const gl = this.gl;
    const t = this.tex(this.w, this.h, 'u8');
    this.run('render', FULL_VS, RENDER_FS, [t], this.renderUniforms(this.w, this.h, [1, 0, 0, 0, 1, 0, 0, 0, 1]));
    const px = new Uint8Array(this.w * this.h * 4);
    gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.free(t);
    const c = document.createElement('canvas');
    c.width = this.w; c.height = this.h;
    const img = new ImageData(this.w, this.h);
    const row = this.w * 4;
    for (let y = 0; y < this.h; y++) img.data.set(px.subarray((this.h - 1 - y) * row, (this.h - y) * row), y * row);
    c.getContext('2d')!.putImageData(img, 0, 0);
    return new Promise((res) => c.toBlob((b) => res(b!), 'image/png'));
  }

  destroy() {
    const gl = this.gl;
    for (const e of [...this.undo, ...this.redo]) this.freeEntry(e);
    for (const t of [this.paintA, this.paintB, this.surfA, this.surfB, this.waterA, this.waterB, this.wpigA, this.wpigB, this.prevPaint, this.prevSurf, this.brushA, this.brushB, this.paper]) this.free(t);
    if (this.ref) this.free(this.ref);
    for (const f of this.fbos.values()) gl.deleteFramebuffer(f);
    for (const { p } of this.progs.values()) gl.deleteProgram(p);
  }
}
