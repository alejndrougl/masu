import { describe, expect, it } from 'vitest';
import { clampCrop, cropForWidth, cropLoss, fitZoom, frameRect, placement } from './canvas';

// Foto apaisada 4000 × 3000 (4:3) en un lienzo vertical de 20 × 25 cm.
const IW = 4000;
const IH = 3000;
const canvas = { w: 20, h: 25 };
const aspect = canvas.w / canvas.h;

describe('encuadre: llenar o encajar', () => {
  it('con zoom 1 la foto llena el lienzo y se recorta, sin bordes', () => {
    const p = placement(IW, IH, canvas, { cx: 0.5, cy: 0.5, zoom: 1 });
    expect(p.left + p.right + p.top + p.bottom).toBe(0);
    expect(cropLoss(IW, IH, aspect, { cx: 0.5, cy: 0.5, zoom: 1 })).toBeGreaterThan(0.3);
  });

  it('encajada, la foto entra completa y sobran bordes arriba y abajo', () => {
    const crop = { cx: 0.5, cy: 0.5, zoom: fitZoom(IW, IH, aspect) };
    expect(cropLoss(IW, IH, aspect, crop)).toBeLessThan(1e-9);
    const p = placement(IW, IH, canvas, crop);
    // 20 cm de ancho → 15 cm de alto; sobran 10 cm repartidos: 5 arriba y 5 abajo.
    expect(p.w).toBeCloseTo(20, 6);
    expect(p.h).toBeCloseTo(15, 6);
    expect(p.top).toBeCloseTo(5, 6);
    expect(p.bottom).toBeCloseTo(5, 6);
    expect(p.left).toBe(0);
    expect(p.right).toBe(0);
  });

  it('la foto se puede subir dentro del lienzo y los bordes cambian', () => {
    const crop = clampCrop(IW, IH, aspect, { cx: 0.5, cy: 5, zoom: fitZoom(IW, IH, aspect) });
    const p = placement(IW, IH, canvas, crop);
    expect(p.top + p.bottom).toBeCloseTo(10, 6);
    // La vista baja hasta el tope: la foto queda pegada arriba y todo el borde sobra abajo.
    expect(p.top).toBeCloseTo(0, 6);
    expect(p.bottom).toBeCloseTo(10, 6);
  });

  it('se puede pedir un ancho exacto en cm, como en Word', () => {
    const crop = cropForWidth(IW, IH, canvas, 12, { cx: 0.5, cy: 0.5, zoom: 1 });
    const p = placement(IW, IH, canvas, crop);
    expect(p.w).toBeCloseTo(12, 6);
    expect(p.h).toBeCloseTo(9, 6);
    expect(p.left).toBeCloseTo(4, 6);
    expect(p.top).toBeCloseTo(8, 6);
  });

  it('con zoom ≥ 1 el rectángulo sigue dentro de la foto como antes', () => {
    const r = frameRect(IW, IH, aspect, { cx: 0, cy: 0, zoom: 2 });
    expect(r.x).toBe(0);
    expect(r.y).toBe(0);
    expect(r.w).toBeLessThan(IW);
  });
});
