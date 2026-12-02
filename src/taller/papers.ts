// Papeles y lienzos generados por código: se repiten sin costura y no pesan nada en la descarga.
// Canal r = relieve, g = absorción, b = huecos donde granula el pigmento.

export type PaperId = 'lino' | 'algodon' | 'acuarela_grueso' | 'acuarela_fino' | 'liso' | 'tabla';
export interface Paper { id: PaperId; size: number; scale: number; color: [number, number, number]; data: Uint8Array }

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Ruido de valor que se repite cada `n` píxeles, con `cells` celdas por lado. */
function valueNoise(n: number, cells: number, rand: () => number): Float32Array {
  const g = new Float32Array(cells * cells).map(() => rand());
  const out = new Float32Array(n * n);
  const sm = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < n; y++) {
    const fy = (y / n) * cells, y0 = Math.floor(fy), ty = sm(fy - y0);
    for (let x = 0; x < n; x++) {
      const fx = (x / n) * cells, x0 = Math.floor(fx), tx = sm(fx - x0);
      const a = g[(y0 % cells) * cells + (x0 % cells)], b = g[(y0 % cells) * cells + ((x0 + 1) % cells)];
      const c = g[((y0 + 1) % cells) * cells + (x0 % cells)], d = g[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
      out[y * n + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

function fbm(n: number, octaves: [number, number][], seed: number) {
  const rand = rng(seed);
  const out = new Float32Array(n * n);
  let total = 0;
  for (const [cells, amp] of octaves) {
    const o = valueNoise(n, cells, rand);
    for (let i = 0; i < out.length; i++) out[i] += o[i] * amp;
    total += amp;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function normalize(a: Float32Array) {
  let lo = Infinity, hi = -Infinity;
  for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const k = 1 / (hi - lo || 1);
  for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) * k;
  return a;
}

/** Tela tafetán: hilos irregulares que pasan por encima y por debajo, con nudos. */
function weave(n: number, threads: number, seed: number, irregular: number) {
  const rand = rng(seed);
  const thickV = Array.from({ length: threads }, () => 1 + irregular * (rand() - 0.5));
  const thickH = Array.from({ length: threads }, () => 1 + irregular * (rand() - 0.5));
  const wobble = fbm(n, [[8, 1], [16, 0.5]], seed + 1);
  const slub = fbm(n, [[threads / 2, 1]], seed + 2);
  const fiber = fbm(n, [[n / 4, 1], [n / 2, 0.6]], seed + 3);
  const h = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const ox = (wobble[i] - 0.5) * 0.35;
      const u = (x / n) * threads + ox, v = (y / n) * threads + ox * 0.7;
      const iu = ((Math.floor(u) % threads) + threads) % threads, iv = ((Math.floor(v) % threads) + threads) % threads;
      const pv = Math.abs(Math.sin(Math.PI * u)) ** (0.55 * thickV[iu]);
      const ph = Math.abs(Math.sin(Math.PI * v)) ** (0.55 * thickH[iv]);
      const over = (Math.floor(u) + Math.floor(v)) % 2 === 0;
      const t = over ? pv * (0.55 + 0.45 * ph) : ph * (0.55 + 0.45 * pv);
      h[i] = t + 0.25 * (slub[i] - 0.5) + 0.12 * (fiber[i] - 0.5);
    }
  }
  return normalize(h);
}

function pack(n: number, rel: Float32Array, abs: Float32Array, pockets: Float32Array) {
  const d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    d[i * 4] = Math.round(rel[i] * 255);
    d[i * 4 + 1] = Math.round(abs[i] * 255);
    d[i * 4 + 2] = Math.round(pockets[i] * 255);
    d[i * 4 + 3] = 255;
  }
  return d;
}

const cache = new Map<PaperId, Paper>();

export function makePaper(id: PaperId): Paper {
  const hit = cache.get(id);
  if (hit) return hit;
  const n = 512;
  let p: Paper;
  if (id === 'lino' || id === 'algodon') {
    const rel = weave(n, id === 'lino' ? 96 : 128, id === 'lino' ? 11 : 12, id === 'lino' ? 0.6 : 0.3);
    const abs = fbm(n, [[16, 1], [64, 0.5]], 5);
    const pockets = rel.map((v) => Math.max(0, 0.6 - v) / 0.6);
    p = { id, size: n, scale: id === 'lino' ? 2 : 1.2, color: [236, 228, 212], data: pack(n, rel, abs, pockets) };
  } else if (id === 'acuarela_grueso' || id === 'acuarela_fino') {
    const coarse = id === 'acuarela_grueso';
    const rel = normalize(fbm(n, coarse ? [[12, 1], [24, 0.8], [48, 0.5], [128, 0.25]] : [[32, 0.6], [64, 1], [128, 0.5], [256, 0.25]], coarse ? 21 : 22));
    const abs = normalize(fbm(n, [[8, 1], [32, 0.6]], 23));
    const pockets = rel.map((v) => Math.max(0, 0.55 - v) / 0.55);
    p = { id, size: n, scale: coarse ? 1.6 : 1, color: [247, 244, 236], data: pack(n, rel, abs, pockets) };
  } else if (id === 'tabla') {
    const strokes = new Float32Array(n * n);
    const fine = fbm(n, [[4, 1], [256, 0.15]], 31);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) strokes[y * n + x] = 0.5 + 0.5 * Math.sin((y / n) * Math.PI * 2 * 24 + fine[y * n + x] * 6);
    const rel = normalize(strokes.map((v, i) => v * 0.6 + fine[i] * 0.4));
    p = { id, size: n, scale: 2, color: [244, 241, 233], data: pack(n, rel, fbm(n, [[8, 1]], 32), rel.map((v) => 0.2 * (1 - v))) };
  } else {
    const rel = normalize(fbm(n, [[64, 0.5], [256, 1]], 41)).map((v) => v * 0.35);
    p = { id, size: n, scale: 1, color: [250, 249, 245], data: pack(n, rel, rel.map(() => 0.4), rel.map(() => 0.05)) };
  }
  cache.set(id, p);
  return p;
}

export const PAPER_ORDER: PaperId[] = ['lino', 'algodon', 'acuarela_grueso', 'acuarela_fino', 'tabla', 'liso'];
