// Motor de pintura del Taller (WebGL2). Sin dependencias de React ni de los modelos de Masu.
import {
  COMP_FS, COPY_FS, DAB_FS, DRY_FS, FILL_FS, FLOW_FS, FULL_VS, MERGE_FS, PICKUP_FS, QUAD_VS, RENDER_FS, SET_FS, SETTLE_FS, WATER_DAB_FS,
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

export interface Layer {
  id: number;
  name: string;
  paint: Tex;
  surf: Tex;
  visible: boolean;
  opacity: number;
  wetBox: Rect | null;
  wetUntil: number;
}

/** Lo que la UI necesita saber de cada capa. */
export interface LayerInfo { id: number; name: string; visible: boolean; opacity: number; active: boolean }

interface Tile { x: number; y: number; w: number; h: number; paint: Tex; surf: Tex }
type Hist =
  | { kind: 'tiles'; layer: Layer; tiles: Tile[] }
  | { kind: 'add'; layer: Layer; index: number }
  | { kind: 'remove'; layer: Layer; index: number }
  | { kind: 'merge'; upper: Layer; index: number; lower: Layer; tiles: Tile[] };

export interface SavedLayer { name: string; visible: boolean; opacity: number; paint: Uint16Array; surf: Uint16Array }
export interface SavedProject { w: number; h: number; active: number; layers: SavedLayer[] }

const BRUSH = 64;
const TILE = 128;
const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const toLin = (c: Rgb): Rgb => [lin(c[0]), lin(c[1]), lin(c[2])];

// float32 <-> float16, para guardar el proyecto a la mitad de tamaño
const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
function toHalf(v: number) {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  let e = ((x >>> 23) & 0xff) - 127 + 15;
  const m = x & 0x7fffff;
  if (e <= 0) return sign;
  if (e >= 31) return sign | 0x7bff;
  return sign | (e << 10) | (m >>> 13);
}

export class PaintEngine {
  readonly gl: WebGL2RenderingContext;
  readonly w: number;
  readonly h: number;
  readonly maxLayers: number;
  private progs = new Map<string, { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }>();
  private fbos = new Map<string, WebGLFramebuffer>();
  private vao: WebGLVertexArrayObject;
  layers: Layer[] = [];
  active = 0;
  paintB!: Tex; surfB!: Tex;
  waterA!: Tex; waterB!: Tex; wpigA!: Tex; wpigB!: Tex;
  below!: Tex; above!: Tex; aboveH!: Tex;
  brushA!: Tex; brushB!: Tex;
  paper!: Tex;
  ref: Tex | null = null;
  paperScale = 1024;
  paperColor: Rgb = [246, 243, 236];
  private undo: Hist[] = [];
  private redo: Hist[] = [];
  private strokeTiles: Map<string, Tile> | null = null;
  private waterBox: Rect | null = null;
  private waterLayer: Layer | null = null;
  private waterFrames = 0;
  private stroke: StrokeSettings | null = null;
  private seed = 0;
  private layerSeq = 1;
  private compDirty = true;
  /** inclinación del lienzo para que el agua escurra: vector en píxeles por paso */
  gravity: [number, number] = [0, 0];
  view = { x: 0, y: 0, scale: 1, rot: 0 };
  light = { azimuth: -2.3, elevation: 0.75 };
  relief = 1;
  showWet = false;
  private _refAlpha = 0;
  dirty = true;
  /** hubo cambios desde el último guardado */
  changed = false;
  layerName = (n: number) => `Capa ${n}`;
  /** se llama cuando cambia lo que se puede deshacer o la lista de capas */
  onHistory: (() => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement, w: number, h: number) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false, desynchronized: true } as WebGLContextAttributes);
    if (!gl) throw new Error('webgl2');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('float');
    this.gl = gl;
    this.w = w;
    this.h = h;
    // una capa ocupa dos texturas de media precisión; se deja lugar para el resto del motor
    this.maxLayers = Math.max(3, Math.min(16, Math.floor(480e6 / (w * h * 16))));
    this.vao = gl.createVertexArray()!;
    const f16 = () => this.tex(w, h, 'f16');
    this.paintB = f16(); this.surfB = f16();
    this.waterA = this.tex(w, h, 'rg16'); this.waterB = this.tex(w, h, 'rg16');
    this.wpigA = f16(); this.wpigB = f16();
    this.below = f16(); this.above = f16(); this.aboveH = this.tex(w, h, 'rg16');
    this.brushA = this.tex(BRUSH, BRUSH, 'f16'); this.brushB = this.tex(BRUSH, BRUSH, 'f16');
    this.paper = this.tex(4, 4, 'u8', true);
    this.layers = [this.newLayer()];
    this.fitView();
  }

  /** Capa activa (compatibilidad con las pruebas). */
  get paintA() { return this.layers[this.active].paint; }
  get surfA() { return this.layers[this.active].surf; }
  get refAlpha() { return this._refAlpha; }
  set refAlpha(v: number) { if (v !== this._refAlpha) { this._refAlpha = v; this.compDirty = true; this.dirty = true; } }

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
    this.prog('comp', QUAD_VS, COMP_FS); this.prog('merge', QUAD_VS, MERGE_FS); this.prog('render', FULL_VS, RENDER_FS);
  }

  private nextId = 1;
  private idOf(t: Tex) {
    const o = t.tex as unknown as { __id?: number };
    if (o.__id === undefined) o.__id = this.nextId++;
    return o.__id;
  }
  private fbo(targets: Tex[]) {
    const key = targets.map((t) => this.idOf(t)).join(',');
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
    if (src === dst) return;
    const gl = this.gl;
    // crear un framebuffer nuevo lo enlaza a ambos lados: se piden los dos antes de enlazar
    const read = this.fbo([src]);
    const draw = this.fbo([dst]);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    gl.blitFramebuffer(r.x, r.y, r.x + r.w, r.y + r.h, dx, dy, dx + r.w, dy + r.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  private zero(t: Tex, scratch: Tex, r: Rect) {
    this.run('set', QUAD_VS, SET_FS, [scratch], { uSrc: t, uMul: [0, 0, 0, 0], uAdd: [0, 0, 0, 0] }, r);
    this.blit(scratch, t, r);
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
  private get all(): Rect { return { x: 0, y: 0, w: this.w, h: this.h }; }

  // ---------- capas ----------
  private newLayer(name?: string): Layer {
    const n = this.layerSeq++;
    return { id: n, name: name ?? this.layerName(n), paint: this.tex(this.w, this.h, 'f16'), surf: this.tex(this.w, this.h, 'f16'), visible: true, opacity: 1, wetBox: null, wetUntil: 0 };
  }
  private freeLayer(l: Layer) { this.free(l.paint); this.free(l.surf); }

  layerList(): LayerInfo[] {
    return this.layers.map((l, i) => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, active: i === this.active })).reverse();
  }
  private touched() { this.compDirty = true; this.dirty = true; this.changed = true; this.onHistory?.(); }

  setActive(id: number) {
    const i = this.layers.findIndex((l) => l.id === id);
    if (i >= 0 && i !== this.active) { this.active = i; this.compDirty = true; this.dirty = true; this.onHistory?.(); }
  }
  setLayerProps(id: number, p: { visible?: boolean; opacity?: number; name?: string }) {
    const l = this.layers.find((x) => x.id === id);
    if (!l) return;
    Object.assign(l, p);
    this.touched();
  }
  addLayer() {
    if (this.layers.length >= this.maxLayers) return false;
    const l = this.newLayer();
    const index = this.active + 1;
    this.layers.splice(index, 0, l);
    this.active = index;
    this.record({ kind: 'add', layer: l, index });
    this.touched();
    return true;
  }
  duplicateLayer() {
    if (this.layers.length >= this.maxLayers) return false;
    const src = this.layers[this.active];
    const l = this.newLayer(`${src.name} +`);
    l.opacity = src.opacity;
    this.blit(src.paint, l.paint, this.all);
    this.blit(src.surf, l.surf, this.all);
    const index = this.active + 1;
    this.layers.splice(index, 0, l);
    this.active = index;
    this.record({ kind: 'add', layer: l, index });
    this.touched();
    return true;
  }
  removeLayer() {
    if (this.layers.length <= 1) return;
    const index = this.active;
    const [l] = this.layers.splice(index, 1);
    if (this.waterLayer === l) this.dropWater();
    this.active = Math.max(0, index - 1);
    this.record({ kind: 'remove', layer: l, index });
    this.touched();
  }
  moveLayer(dir: 1 | -1) {
    const i = this.active, j = i + dir;
    if (j < 0 || j >= this.layers.length) return;
    [this.layers[i], this.layers[j]] = [this.layers[j], this.layers[i]];
    this.active = j;
    this.touched();
  }
  mergeDown() {
    const i = this.active;
    if (i === 0) return;
    const upper = this.layers[i], lower = this.layers[i - 1];
    const tiles = this.snapshot(lower, this.all);
    this.run('merge', QUAD_VS, MERGE_FS, [this.paintB, this.surfB], {
      uLowP: lower.paint, uLowS: lower.surf, uUpP: upper.paint, uUpS: upper.surf, uLowOp: lower.visible ? lower.opacity : 0, uUpOp: upper.visible ? upper.opacity : 0,
    }, this.all);
    this.blit(this.paintB, lower.paint, this.all);
    this.blit(this.surfB, lower.surf, this.all);
    lower.opacity = 1;
    lower.visible = true;
    this.layers.splice(i, 1);
    if (this.waterLayer === upper) this.waterLayer = lower;
    this.active = i - 1;
    this.record({ kind: 'merge', upper, index: i, lower, tiles });
    this.touched();
  }

  /** Recalcula la caché de capas de abajo y de arriba. */
  private compose() {
    const base = { uPaper: this.paper, uRef: this.ref ?? this.paper, uPaperColor: toLin(this.paperColor), uPaperScale: this.paperScale, uRefAlpha: this.ref ? this._refAlpha : 0 };
    // abajo: papel + capas visibles bajo la activa; ping-pong entre below y paintB (surfB recibe la salida que no se usa)
    const below = this.layers.slice(0, this.active).filter((l) => l.visible);
    const chain: (Layer | null)[] = below.length ? below : [null];
    let src: Tex = this.paintB, dst: Tex = this.below;
    chain.forEach((l, k) => {
      this.run('comp', QUAD_VS, COMP_FS, [dst, this.surfB], {
        ...base, uAcc: src, uAccH: this.aboveH, uPaint: l?.paint ?? this.paper, uSurf: l?.surf ?? this.paper, uFirst: k === 0 ? 1 : 0, uOpacity: l ? l.opacity : 0, uMode: 0,
      }, this.all);
      [src, dst] = [dst, src];
    });
    if (src !== this.below) this.blit(src, this.below, this.all);
    // arriba: capas visibles sobre la activa, mezcladas entre sí; ping-pong entre above/surfB y aboveH/waterB
    const up = this.layers.slice(this.active + 1).filter((l) => l.visible);
    if (!up.length) {
      this.run('set', QUAD_VS, SET_FS, [this.above], { uSrc: this.paintB, uMul: [0, 0, 0, 0], uAdd: [0, 0, 0, 0] }, this.all);
      this.run('set', QUAD_VS, SET_FS, [this.aboveH], { uSrc: this.waterB, uMul: [0, 0, 0, 0], uAdd: [0, 0, 0, 0] }, this.all);
    } else {
      let cs: Tex = this.surfB, hs: Tex = this.waterB, cd: Tex = this.above, hd: Tex = this.aboveH;
      up.forEach((l, k) => {
        this.run('comp', QUAD_VS, COMP_FS, [cd, hd], { ...base, uAcc: cs, uAccH: hs, uPaint: l.paint, uSurf: l.surf, uFirst: k === 0 ? 1 : 0, uOpacity: l.opacity, uMode: 1 }, this.all);
        [cs, cd] = [cd, cs];
        [hs, hd] = [hd, hs];
      });
      if (cs !== this.above) { this.blit(cs, this.above, this.all); this.blit(hs, this.aboveH, this.all); }
    }
    this.compDirty = false;
  }

  // ---------- historial ----------
  /** Guarda (una vez por trazo) los mosaicos de la capa que se van a tocar. */
  private snapshot(layer: Layer, r: Rect, into?: Map<string, Tile>): Tile[] {
    const out: Tile[] = [];
    for (let ty = Math.floor(r.y / TILE); ty * TILE < r.y + r.h; ty++) {
      for (let tx = Math.floor(r.x / TILE); tx * TILE < r.x + r.w; tx++) {
        const key = `${tx},${ty}`;
        if (into?.has(key)) continue;
        const x = tx * TILE, y = ty * TILE, w = Math.min(TILE, this.w - x), h = Math.min(TILE, this.h - y);
        if (w <= 0 || h <= 0) continue;
        const t: Tile = { x, y, w, h, paint: this.tex(w, h, 'f16'), surf: this.tex(w, h, 'f16') };
        this.blit(layer.paint, t.paint, { x, y, w, h }, 0, 0);
        this.blit(layer.surf, t.surf, { x, y, w, h }, 0, 0);
        into?.set(key, t);
        out.push(t);
      }
    }
    return out;
  }
  /** Intercambia los mosaicos guardados con lo que hay en la capa; devuelve lo que había. */
  private swapTiles(layer: Layer, tiles: Tile[]): Tile[] {
    return tiles.map((t) => {
      const back: Tile = { ...t, paint: this.tex(t.w, t.h, 'f16'), surf: this.tex(t.w, t.h, 'f16') };
      const r = { x: t.x, y: t.y, w: t.w, h: t.h };
      this.blit(layer.paint, back.paint, r, 0, 0);
      this.blit(layer.surf, back.surf, r, 0, 0);
      const src = { x: 0, y: 0, w: t.w, h: t.h };
      this.blit(t.paint, layer.paint, src, t.x, t.y);
      this.blit(t.surf, layer.surf, src, t.x, t.y);
      this.free(t.paint); this.free(t.surf);
      if (this.waterLayer === layer) { this.zero(this.waterA, this.waterB, r); this.zero(this.wpigA, this.wpigB, r); }
      return back;
    });
  }
  private bytes(e: Hist) {
    const tb = (ts: Tile[]) => ts.reduce((s, t) => s + t.w * t.h * 16, 0);
    if (e.kind === 'tiles') return tb(e.tiles);
    if (e.kind === 'merge') return tb(e.tiles) + this.w * this.h * 16;
    return this.w * this.h * 16;
  }
  /** Libera lo que guarda una entrada que se sale del historial. */
  private drop(e: Hist, fromUndo: boolean) {
    const ft = (ts: Tile[]) => ts.forEach((t) => { this.free(t.paint); this.free(t.surf); });
    if (e.kind === 'tiles') ft(e.tiles);
    else if (e.kind === 'merge') { ft(e.tiles); if (fromUndo) this.freeLayer(e.upper); }
    else if (e.kind === 'remove' && fromUndo) this.freeLayer(e.layer);
    else if (e.kind === 'add' && !fromUndo) this.freeLayer(e.layer);
  }
  private record(e: Hist) {
    for (const r of this.redo) this.drop(r, false);
    this.redo = [];
    this.undo.push(e);
    let total = this.undo.reduce((s, x) => s + this.bytes(x), 0);
    while ((total > 200e6 || this.undo.length > 60) && this.undo.length > 1) {
      const old = this.undo.shift()!;
      total -= this.bytes(old);
      this.drop(old, true);
    }
  }
  private apply(e: Hist, undo: boolean): Hist {
    if (e.kind === 'tiles') return { ...e, tiles: this.swapTiles(e.layer, e.tiles) };
    const insert = (l: Layer, i: number) => { this.layers.splice(i, 0, l); this.active = i; };
    const remove = (l: Layer) => { const i = this.layers.indexOf(l); if (i >= 0) this.layers.splice(i, 1); this.active = Math.max(0, Math.min(this.layers.length - 1, i - 1)); };
    if (e.kind === 'add') { if (undo) remove(e.layer); else insert(e.layer, e.index); return e; }
    if (e.kind === 'remove') { if (undo) insert(e.layer, e.index); else remove(e.layer); return e; }
    // combinar: deshacer restaura la de abajo y vuelve a poner la de arriba
    const tiles = this.swapTiles(e.lower, e.tiles);
    if (undo) insert(e.upper, e.index); else { remove(e.upper); this.active = this.layers.indexOf(e.lower); }
    return { ...e, tiles };
  }
  canUndo() { return this.undo.length > 0; }
  canRedo() { return this.redo.length > 0; }
  undoStep() { const e = this.undo.pop(); if (!e) return; this.redo.push(this.apply(e, true)); this.touched(); }
  redoStep() { const e = this.redo.pop(); if (!e) return; this.undo.push(this.apply(e, false)); this.touched(); }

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
    this.compDirty = true;
    this.dirty = true;
  }

  setReference(img: TexImageSource | null) {
    if (this.ref) { this.free(this.ref); this.ref = null; }
    this.compDirty = true;
    this.dirty = true;
    if (!img) return;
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
  }

  // ---------- trazos ----------
  beginStroke(s: StrokeSettings) {
    this.stroke = s;
    this.seed = Math.random();
    this.strokeTiles = new Map();
    const m = s.medium;
    const color = toLin(s.color);
    this.run('fill', FULL_VS, FILL_FS, [this.brushB], { uBrush: this.brushA, uColor: color, uLoad: m.charge > 0 ? s.load * m.charge : 0, uClean: s.clean || m.charge === 0 ? 1 : 0, uKeepDirt: 0.35 });
    if (m.charge === 0) this.run('set', QUAD_VS, SET_FS, [this.brushB], { uSrc: this.brushA, uMul: [0, 0, 0, 0], uAdd: [0, 0, 0, 0] });
    [this.brushA, this.brushB] = [this.brushB, this.brushA];
  }

  dab(d: Dab) {
    const s = this.stroke;
    if (!s) return;
    const layer = this.layers[this.active];
    if (!layer.visible) return;
    const m = s.medium;
    const tiltGrow = 1 + d.tilt * m.tiltSpread;
    const radius = Math.max(0.6, s.size * (m.minSize + (1 - m.minSize) * d.pressure ** m.sizeCurve) * tiltGrow);
    const aspect = m.aspect * (1 + d.tilt * m.tiltSpread * 0.8);
    const ang = m.followAzimuth && d.azimuth !== null && d.tilt > 0.25 ? d.azimuth : d.angle;
    const axis = [Math.cos(ang), Math.sin(ang)];
    const reach = radius * Math.max(aspect, 1) + 2;
    const rect = this.clip({ x: d.x - reach, y: d.y - reach, w: reach * 2, h: reach * 2 });
    if (!rect) return;
    this.snapshot(layer, rect, this.strokeTiles!);
    const press = m.flowCurve === 0 ? 1 : d.pressure ** m.flowCurve;
    const common = {
      uCenter: [d.x, d.y], uRadius: radius, uAspect: aspect, uAxis: axis, uPress: press, uHard: m.hardness,
      uBristles: m.bristles, uBristleAmt: m.bristleAmt, uSeed: this.seed, uSquare: m.square,
    };
    const water = m.water + s.water * m.waterFromSlider;
    if (m.paints) {
      this.run('dab', QUAD_VS, DAB_FS, [this.paintB, this.surfB], {
        ...common, uPaint: layer.paint, uSurf: layer.surf, uBrush: this.brushA, uPaper: this.paper, uPaperScale: this.paperScale,
        uFlow: m.flow * (1 - s.water * m.waterThins), uCover: m.cover * (1 - s.water * m.waterThins * 0.7), uImpasto: m.impasto * (1 - s.water * 0.8),
        uWet: m.wet, uDryRate: m.dryRate, uOil: m.oil, uKnife: m.knife, uDryBrush: m.dryBrush, uErase: m.erase ? 1 : 0,
      }, rect);
    }
    if (water > 0.001 || m.lift > 0) {
      // el agua pertenece a una capa: si se pinta con agua en otra, la anterior se asienta primero
      if (this.waterLayer && this.waterLayer !== layer) this.settleAll();
      this.waterLayer = layer;
      this.run('wdab', QUAD_VS, WATER_DAB_FS, [this.waterB, this.wpigB], {
        ...common, uWater: this.waterA, uWPig: this.wpigA, uBrush: this.brushA, uWaterAmt: water * m.spacing * 1.8, uPigment: m.pigment * (m.paints ? 0.6 : 1) * m.spacing * 4, uLift: m.lift,
      }, rect);
      this.blit(this.waterB, this.waterA, rect);
      this.blit(this.wpigB, this.wpigA, rect);
      this.waterBox = this.union(this.waterBox, rect);
      this.waterFrames = Math.max(this.waterFrames, 900);
    }
    this.run('pickup', FULL_VS, PICKUP_FS, [this.brushB], {
      ...common, uPaint: layer.paint, uSurf: layer.surf, uBrush: this.brushA, uSize: [this.w, this.h],
      uPickup: m.pickup, uRewet: m.rewet, uDeplete: m.deplete,
    });
    [this.brushA, this.brushB] = [this.brushB, this.brushA];
    if (m.paints) {
      this.blit(this.paintB, layer.paint, rect);
      this.blit(this.surfB, layer.surf, rect);
      if (m.dryRate > 0) { layer.wetBox = this.union(layer.wetBox, rect); layer.wetUntil = Math.max(layer.wetUntil, performance.now() + 1500 / m.dryRate); }
    }
    if (m.erase && this.waterLayer === layer) { this.zero(this.waterA, this.waterB, rect); this.zero(this.wpigA, this.wpigB, rect); }
    this.dirty = true;
    this.changed = true;
  }

  endStroke() {
    this.stroke = null;
    const tiles = this.strokeTiles ? [...this.strokeTiles.values()] : [];
    this.strokeTiles = null;
    if (!tiles.length) return;
    this.record({ kind: 'tiles', layer: this.layers[this.active], tiles });
    this.onHistory?.();
  }

  // ---------- agua y secado ----------
  /** Un paso de simulación; devuelve si sigue habiendo agua corriendo. */
  step(dt: number, opts: { evap: number; settle: number; granulation: number; edgeDark: number; flow: number }) {
    let busy = false;
    const wl = this.waterLayer;
    if (this.waterBox && this.waterFrames > 0 && wl) {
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
          uWater: this.waterB, uWPig: this.wpigB, uPaint: wl.paint, uSurf: wl.surf, uPaper: this.paper, uPaperScale: this.paperScale,
          uEvap: final ? 10 : opts.evap, uSettle: final ? 1 : opts.settle, uGranulation: opts.granulation, uEdgeDark: opts.edgeDark, uPaperDry: 0.004,
        }, box);
        this.blit(this.paintB, wl.paint, box);
        this.blit(this.surfB, wl.surf, box);
        this.waterFrames--;
        if (this.waterFrames <= 0) { this.waterBox = null; break; }
      }
      if (wl !== this.layers[this.active]) this.compDirty = true;
      busy = true;
      this.dirty = true;
    }
    for (const l of this.layers) {
      if (l.wetBox && performance.now() > l.wetUntil) l.wetBox = null;
      if (!l.wetBox) continue;
      const box = this.clip(l.wetBox)!;
      this.run('dry', QUAD_VS, DRY_FS, [this.surfB], { uSurf: l.surf, uDt: dt, uSpeed: 1 }, box);
      this.blit(this.surfB, l.surf, box);
      this.dirty = true;
    }
    return busy;
  }

  private settleAll() {
    if (this.waterBox && this.waterLayer) { this.waterFrames = 1; this.step(0, { evap: 10, settle: 1, granulation: 0, edgeDark: 0, flow: 0 }); }
  }
  private dropWater() {
    this.zero(this.waterA, this.waterB, this.all);
    this.zero(this.wpigA, this.wpigB, this.all);
    this.waterBox = null;
    this.waterLayer = null;
    this.waterFrames = 0;
  }

  /** Lo que haría un secador: todo seco, el pigmento del agua se queda en el papel. */
  dryAll() {
    this.settleAll();
    for (const l of this.layers) {
      this.run('set', QUAD_VS, SET_FS, [this.surfB], { uSrc: l.surf, uMul: [1, 0, 1, 1], uAdd: [0, 0, 0, 0] }, this.all);
      this.blit(this.surfB, l.surf, this.all);
      l.wetBox = null;
    }
    this.compDirty = true;
    this.dirty = true;
  }

  /** Moja todo el papel (para acuarela húmedo sobre húmedo) en la capa activa. */
  wetAll(amount = 0.25) {
    const layer = this.layers[this.active];
    if (this.waterLayer && this.waterLayer !== layer) this.settleAll();
    this.waterLayer = layer;
    this.run('set', QUAD_VS, SET_FS, [this.waterB], { uSrc: this.waterA, uMul: [1, 1, 1, 1], uAdd: [amount, 1, 0, 0] }, this.all);
    this.blit(this.waterB, this.waterA, this.all);
    this.waterBox = this.all;
    this.waterFrames = Math.max(this.waterFrames, 1200);
    this.dirty = true;
  }

  private clearHistory() {
    for (const e of this.undo) this.drop(e, true);
    for (const e of this.redo) this.drop(e, false);
    this.undo = []; this.redo = [];
  }

  clearAll() {
    this.clearHistory();
    this.dropWater();
    for (const l of this.layers) this.freeLayer(l);
    this.layerSeq = 1;
    this.layers = [this.newLayer()];
    this.active = 0;
    this.touched();
  }

  // ---------- proyecto ----------
  private readHalf(t: Tex): Uint16Array {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo([t]));
    const f = new Float32Array(this.w * this.h * 4);
    gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.FLOAT, f);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const out = new Uint16Array(f.length);
    for (let i = 0; i < f.length; i++) out[i] = toHalf(f[i]);
    return out;
  }
  serialize(): SavedProject {
    this.settleAll();
    this.changed = false;
    return {
      w: this.w, h: this.h, active: this.active,
      layers: this.layers.map((l) => ({ name: l.name, visible: l.visible, opacity: l.opacity, paint: this.readHalf(l.paint), surf: this.readHalf(l.surf) })),
    };
  }
  load(p: SavedProject) {
    if (p.w !== this.w || p.h !== this.h || !p.layers.length) return false;
    this.clearHistory();
    this.dropWater();
    for (const l of this.layers) this.freeLayer(l);
    this.layerSeq = 1;
    this.layers = p.layers.slice(0, this.maxLayers).map((s) => {
      const l = this.newLayer(s.name);
      l.visible = s.visible;
      l.opacity = s.opacity;
      this.free(l.paint); this.free(l.surf);
      l.paint = this.tex(this.w, this.h, 'f16', false, s.paint);
      l.surf = this.tex(this.w, this.h, 'f16', false, s.surf);
      return l;
    });
    this.active = Math.min(p.active, this.layers.length - 1);
    this.touched();
    this.changed = false;
    return true;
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
    if (this.compDirty) this.compose();
    const layer = this.layers[this.active];
    const L = [Math.cos(this.light.azimuth) * Math.cos(this.light.elevation), Math.sin(this.light.azimuth) * Math.cos(this.light.elevation), Math.sin(this.light.elevation)];
    return {
      uBelow: this.below, uAbove: this.above, uAboveH: this.aboveH, uPaint: layer.paint, uSurf: layer.surf, uWater: this.waterA, uWPig: this.wpigA, uPaper: this.paper,
      uSize: [this.w, this.h], uScreen: [screenW, screenH], uView: view, uPaperScale: this.paperScale, uBg: toLin([32, 31, 30]),
      uLight: L, uRelief: 2.6 * this.relief, uPaperRelief: 0.7 * this.relief, uShowWet: this.showWet ? 1 : 0, uActiveOp: layer.visible ? layer.opacity : 0,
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
    this.clearHistory();
    for (const l of this.layers) this.freeLayer(l);
    for (const t of [this.paintB, this.surfB, this.waterA, this.waterB, this.wpigA, this.wpigB, this.below, this.above, this.aboveH, this.brushA, this.brushB, this.paper]) this.free(t);
    if (this.ref) this.free(this.ref);
    for (const f of this.fbos.values()) gl.deleteFramebuffer(f);
    for (const { p } of this.progs.values()) gl.deleteProgram(p);
  }
}
